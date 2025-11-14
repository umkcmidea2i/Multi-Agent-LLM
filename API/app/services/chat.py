import logging
import json
import asyncio
import time

from app.llama_hack import ChatLlama
from langchain_openai import ChatOpenAI
from langchain_anthropic import ChatAnthropic
from langchain.chat_models import init_chat_model
from langchain_core.messages import (
    SystemMessage,
    AIMessage,
    HumanMessage,
    ToolMessage,
    ToolCall
)

class ChatService:
    def __init__(self, config, tool_service, conversation_store=None):
        self._config = config
        self.tool_service = tool_service
        self.local_model = None
        self.current_model_path = None
        self.conversation_store = conversation_store

    def to_langchain_messages(messages):
        """Convert chat messages to Langchain message format."""
        langchain_messages = []
        for message in messages:
            if message.role == "system":
                langchain_messages.append(SystemMessage(content=message.content))
            elif message.role == "assistant":
                langchain_messages.append(AIMessage(content=message.content, tool_calls=[
                    ToolCall(
                        id=tool_call.id,
                        name=tool_call.function.name,
                        type="tool_call",
                        args=tool_call.function.arguments
                    ) for tool_call in (message.tool_calls or [])]))
            elif message.role == "user":
                langchain_messages.append(HumanMessage(content=message.content))
            elif message.role == "tool":
                langchain_messages.append(ToolMessage(content=message.content, tool_call_id=message.tool_call_id))
        return langchain_messages

    def get_local_model(self, model_name, model_path):
        # Handle empty model_path (use base model)
        cache_key = model_path if model_path else "base_model"
        if self.local_model is None or self.current_model_path != cache_key:
            logging.info(f"Loading local model: {model_name} from {model_path if model_path else 'base model'}")
            if model_path:
                self.local_model = ChatLlama(peft_adapter=model_path, usePeftAdapter=False)
            else:
                self.local_model = ChatLlama(usePeftAdapter=False)
            self.current_model_path = cache_key
        else:
            logging.info(f"Reusing existing local model: {model_name}")
        return self.local_model


    def completion(self, messages, model, active_tools, temperature):
        start_time = time.time()
        # Before converting, store raw messages by agent if applicable
        try:
            if self.conversation_store is not None:
                if model == "Wifi Agent":
                    self.conversation_store.set_messages("Wifi Agent", messages)
                elif model == "Recon Agent":
                    self.conversation_store.set_messages("Recon Agent", messages)
                elif model == "Exploit Agent" or ("Exploit Agent" in str(model)):
                    self.conversation_store.set_messages("Exploit Agent", messages)
        except Exception as e:
            logging.warning(f"Failed to store conversation: {e}")

        messages = ChatService.to_langchain_messages(messages)
        logging.info(f"Chat completion request with {len(messages)} messages and {len(active_tools)} active tools")

        print(f"Model: {model}")

        # Use centralized model configuration from tools.py
        from app.services.tools import get_model_for_agent, MODEL_CONFIG
        
        # Check if this is one of our configured agents
        if model in MODEL_CONFIG:
            llm, is_local = get_model_for_agent(model)
            # Use the model directly from get_model_for_agent (it already handles caching)
            # No need to call get_local_model again
        elif "gpt" in model or "o1" in model or "o3" in model:
            llm = init_chat_model("gpt-4o", model_provider="openai",  disabled_params={"parallel_tool_calls": None})
        elif "claude" in model:
            llm = ChatAnthropic(model=model, temperature=temperature)
        elif "llama" in model:
            if self.local_model is None:
                self.local_model = ChatLlama(usePeftAdapter=False)
            llm = self.local_model

        # Get the active tools from the tools module
        active_tool_instances = [
            self.tool_service.langchain_tools[tool_id] for tool_id in active_tools
        ]

        # Only bind tools if there are active tools
        if active_tool_instances:
            llm = llm.bind_tools(active_tool_instances) #, parallel_tool_calls=False)
            logging.info(f"Bound {len(active_tool_instances)} tools to LLM")
        else:
            logging.info("No tools bound to LLM")

        async def run_tool(tool_call):
            logging.info(f"Running tool {tool_call}")
            arguments = tool_call['args']
            tool_name = tool_call['name']
            logging.info(f"Running tool arguments {arguments}")

            # Default handling
            total_length = 0
            for tool in self.tool_service.langchain_tools.values():
                if tool.name == tool_name:
                    try:
                        async for chunk in tool.func(**arguments):
                            logging.info(f"Tool {tool_name} yielded chunk: {repr(chunk)}")
                            total_length += len(chunk)
                            if total_length > 50000:
                                yield json.dumps({"role": "tool", "content": "OUTPUT TRUNCATED", "tool_call_id": tool_call["id"]}) + "\n"
                                break
                            
                            # Ensure chunk is properly formatted and escaped
                            if chunk is None:
                                chunk = ""
                            elif not isinstance(chunk, str):
                                chunk = str(chunk)
                            
                            # Clean up the chunk to avoid JSON parsing issues
                            chunk = chunk.replace('\n', '\\n').replace('\r', '\\r').replace('\t', '\\t')
                            
                            try:
                                json_payload = {"role": "tool", "content": chunk, "tool_call_id": tool_call["id"]}
                                json_string = json.dumps(json_payload) + "\n"
                                logging.info(f"Sending JSON: {repr(json_string)}")
                                yield json_string
                            except (TypeError, ValueError) as json_error:
                                # If JSON serialization fails, send a safe error message
                                logging.error(f"JSON serialization error: {json_error}, chunk: {repr(chunk)}")
                                safe_chunk = chunk.encode('utf-8', errors='replace').decode('utf-8')
                                yield json.dumps({"role": "tool", "content": f"Error formatting output: {safe_chunk[:100]}...", "tool_call_id": tool_call["id"]}) + "\n"
                            
                            await asyncio.sleep(0)
                    except Exception as e:
                        error_msg = f"Error executing tool {tool_name}: {str(e)}"
                        logging.error(error_msg)
                        yield json.dumps({"role": "tool", "content": error_msg, "tool_call_id": tool_call["id"]}) + "\n"
                    break
            else:
                error_msg = f"Tool {tool_name} not found or not active"
                logging.error(error_msg)
                yield json.dumps({"role": "tool", "content": error_msg, "tool_call_id": tool_call["id"]}) + "\n"


        async def ai_response():
            accumulated_chunks = None
            full_response_content = ""

            async for chunk in llm.astream(messages):
                if accumulated_chunks is None:
                    accumulated_chunks = chunk
                else:
                    accumulated_chunks = accumulated_chunks + chunk

                chunk_content = ""
                if type(chunk.content) == list and len(chunk.content) > 0 and "text" in chunk.content[0]:
                    chunk_content = chunk.content[0]["text"]
                elif type(chunk.content) == str:
                    chunk_content = chunk.content
                
                full_response_content += chunk_content

                yield json.dumps({"role": "assistant", "content": chunk_content,
                                "tool_calls": [
                                    
                                ]}) + "\n"

            # Only include tool calls if the model generated them and we have active tools
            if active_tool_instances and hasattr(accumulated_chunks, 'tool_calls') and accumulated_chunks.tool_calls:
                yield json.dumps({"role": "assistant", "content": "",
                                "tool_calls": [
                                    {
                                        "id": tool_call['id'],
                                        "type": "function",
                                        "function": {
                                            "name": tool_call['name'],
                                            "arguments": tool_call['args']
                                        }
                                    } for tool_call in accumulated_chunks.tool_calls
                                ]}) + "\n"
            
            # After generating response, update the conversation store with the complete conversation
            try:
                if self.conversation_store is not None and full_response_content.strip():
                    # Get the current stored messages and append the AI response
                    current_messages = []
                    if model == "Wifi Agent":
                        current_messages = self.conversation_store.get_messages("Wifi Agent") or []
                    elif model == "Recon Agent":
                        current_messages = self.conversation_store.get_messages("Recon Agent") or []
                    elif model == "Exploit Agent" or ("Exploit Agent" in str(model)):
                        current_messages = self.conversation_store.get_messages("Exploit Agent") or []
                    
                    # Append the AI response to the conversation
                    current_messages.append({"role": "assistant", "content": full_response_content})
                    
                    # Update the store with the complete conversation
                    if model == "Wifi Agent":
                        self.conversation_store.set_messages("Wifi Agent", current_messages)
                    elif model == "Recon Agent":
                        self.conversation_store.set_messages("Recon Agent", current_messages)
                    elif model == "Exploit Agent" or ("Exploit Agent" in str(model)):
                        self.conversation_store.set_messages("Exploit Agent", current_messages)
            except Exception as e:
                logging.warning(f"Failed to update conversation store with AI response: {e}")
        
        # Check if we need to execute tool calls
        # Case 1: Last message is AI with tool_calls (first tool call execution)
        # Case 2: Last message is tool (subsequent tool call execution - need to find parent AI message)
        
        ai_message_with_tools = None
        executed_tool_call_ids = set()
        
        # Find the most recent AI message with tool_calls and collect executed tool_call_ids
        for i in range(len(messages) - 1, -1, -1):
            msg = messages[i]
            if msg.type == "tool" and hasattr(msg, 'tool_call_id'):
                # Track which tool calls have been executed
                executed_tool_call_ids.add(msg.tool_call_id)
            elif msg.type == "ai" and hasattr(msg, 'tool_calls') and len(msg.tool_calls) > 0:
                # Found the AI message with tool calls
                ai_message_with_tools = msg
                break
            elif msg.type == "ai":
                # Found an AI message without tool calls, stop searching
                break
        
        # If we found an AI message with tool calls, check if there are any unexecuted ones
        if ai_message_with_tools is not None:
            for tool_call in ai_message_with_tools.tool_calls:
                if tool_call['id'] not in executed_tool_call_ids:
                    # Execute the first unexecuted tool call
                    logging.info(f"Executing tool call {tool_call['id']} ({tool_call['name']})")
                    return run_tool(tool_call)
            
            # All tool calls have been executed, but we shouldn't reach here normally
            # because the frontend should send a new user message or the AI should continue
            logging.info("All tool calls executed, proceeding with AI response")

        return ai_response()