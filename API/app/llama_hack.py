import re
from typing import Dict, List, Union, Any
import uuid
import json
from pydantic import BaseModel
from transformers import AutoTokenizer, AutoModelForCausalLM, AsyncTextIteratorStreamer, BitsAndBytesConfig
from peft import AutoPeftModelForCausalLM
from langchain_core.messages import BaseMessage, AIMessageChunk, ToolCallChunk
import torch
from threading import Thread
import os
from langchain_core.tools import StructuredTool

class LlamaToolCall(BaseModel):
    name: str
    parameters: Dict[str, Any]


class ChatLlama:
    def __init__(self, model="unsloth/Meta-Llama-3.1-8B-Instruct", peft_adapter="", usePeftAdapter=False):
        self.tokenizer = AutoTokenizer.from_pretrained(model, device_map="cuda")

        self.terminators = [
            self.tokenizer.eos_token_id,
            self.tokenizer.convert_tokens_to_ids("<|eot_id|>"),
            self.tokenizer.convert_tokens_to_ids("<|eom_id|>"),
            self.tokenizer.convert_tokens_to_ids("<|start_header_id|>")
        ]

        self.temperature = 0.3
        self.max_length = 24000

        self.tokenizer.chat_template = open("app/chat_templates/llama_3.1_custom.jinja").read()

        quant_config = BitsAndBytesConfig(
            load_in_8bit=True,
            bnb_4bit_compute_dtype=torch.bfloat16
        )

        if usePeftAdapter and peft_adapter:
            self.model = AutoPeftModelForCausalLM.from_pretrained(
                peft_adapter, 
                trust_remote_code=True,
                device_map="cuda",
                quantization_config=quant_config
            )
        else:
            self.model = AutoModelForCausalLM.from_pretrained(
                model, 
                trust_remote_code=True,
                device_map="cuda",
                quantization_config=quant_config
            )

        self.tokenizer.pad_token = self.tokenizer.eos_token
        self.tools = []
    
    def bind_tools(self, tools: List[StructuredTool]):
        self.tools = []
        
        for tool in tools:
            self.tools.append(tool.args_schema.schema())
        
        return self
    
    def generate(self, inputs, streamer):
        self.model.generate(
            input_ids=inputs.input_ids,
            attention_mask=inputs.attention_mask,
            streamer=streamer,
            temperature=self.temperature,
            max_length=self.max_length,
            eos_token_id=self.terminators
        )
    
    def parse_tool_calls(self, response: str) -> List[ToolCallChunk]:
        """Parse tool calls from model response, handling multiple formats"""
        tool_calls = []
        
        # Method 1: Look for <begin_tool_call>...<end_tool_call> format
        pattern = r"<begin_tool_call>(.*?)<end_tool_call>"
        matches = re.findall(pattern, response, re.DOTALL)
        
        if matches:
            for match in matches:
                try:
                    # Clean up the match
                    match = match.strip()
                    
                    # Apply the existing regex fix for specific formatting issues
                    pattern_fix = r'(?<! )((?:\?.){8}|\.\/data\/wordlists)'
                    fixed_resp = re.sub(pattern_fix, r' \1', match)
                    
                    # Try to parse as JSON first
                    try:
                        llama_tool_call = LlamaToolCall.parse_raw(fixed_resp)
                    except:
                        # If JSON parsing fails, try to convert Python dict syntax to JSON
                        # Replace single quotes with double quotes for valid JSON
                        json_fixed = fixed_resp.replace("'", '"')
                        
                        # Handle the case where 'args' is used instead of 'parameters'
                        if '"args":' in json_fixed and '"parameters":' not in json_fixed:
                            json_fixed = json_fixed.replace('"args":', '"parameters":')
                        
                        # Try parsing as JSON again
                        try:
                            llama_tool_call = LlamaToolCall.parse_raw(json_fixed)
                        except:
                            # Last resort: use eval (dangerous but controlled environment)
                            try:
                                dict_data = eval(fixed_resp)
                                # Handle both 'args' and 'parameters' keys
                                if 'args' in dict_data and 'parameters' not in dict_data:
                                    dict_data['parameters'] = dict_data.pop('args')
                                llama_tool_call = LlamaToolCall(**dict_data)
                            except Exception as eval_error:
                                print(f"All parsing methods failed: {eval_error}")
                                continue
                    
                    tool_call_id = str(uuid.uuid4())
                    
                    langchain_tool_call = ToolCallChunk(
                        name=llama_tool_call.name, 
                        args=llama_tool_call.parameters, 
                        id=tool_call_id
                    )
                    tool_calls.append(langchain_tool_call)
                except Exception as e:
                    print(f"Error parsing tool call with tags: {e}")
                    print(f"Raw match content: {match}")
        
        # Method 2: Look for raw JSON that looks like a tool call
        if not tool_calls:
            # Pattern to match JSON objects that look like tool calls
            json_pattern = r'\{"name":\s*"[^"]+",\s*"parameters":\s*\{[^}]*\}\}'
            json_matches = re.findall(json_pattern, response)
            
            for json_match in json_matches:
                try:
                    # Try to parse as JSON
                    tool_data = json.loads(json_match)
                    
                    # Validate it has the expected structure
                    if "name" in tool_data and "parameters" in tool_data:
                        llama_tool_call = LlamaToolCall(**tool_data)
                        tool_call_id = str(uuid.uuid4())
                        
                        langchain_tool_call = ToolCallChunk(
                            name=llama_tool_call.name,
                            args=llama_tool_call.parameters,
                            id=tool_call_id
                        )
                        tool_calls.append(langchain_tool_call)
                except Exception as e:
                    print(f"Error parsing raw JSON tool call: {e}")
        
        # Method 3: Look for Python dict syntax with single quotes
        if not tool_calls:
            # Pattern to match Python dict objects that look like tool calls
            dict_pattern = r"\{'name':\s*'[^']+',\s*'(?:args|parameters)':\s*\{[^}]*\}\}"
            dict_matches = re.findall(dict_pattern, response)
            
            for dict_match in dict_matches:
                try:
                    # Convert to valid JSON by replacing single quotes with double quotes
                    json_version = dict_match.replace("'", '"')
                    
                    # Handle the case where 'args' is used instead of 'parameters'
                    if '"args":' in json_version and '"parameters":' not in json_version:
                        json_version = json_version.replace('"args":', '"parameters":')
                    
                    tool_data = json.loads(json_version)
                    
                    # Validate it has the expected structure
                    if "name" in tool_data and "parameters" in tool_data:
                        llama_tool_call = LlamaToolCall(**tool_data)
                        tool_call_id = str(uuid.uuid4())
                        
                        langchain_tool_call = ToolCallChunk(
                            name=llama_tool_call.name,
                            args=llama_tool_call.parameters,
                            id=tool_call_id
                        )
                        tool_calls.append(langchain_tool_call)
                except Exception as e:
                    print(f"Error parsing Python dict tool call: {e}")
        
        return tool_calls
    
    async def astream(self, messages: list[BaseMessage]):
        messages = self.convert_to_json(messages)

        prompt = self.tokenizer.apply_chat_template(
            messages, 
            tokenize=False, 
            add_generation_prompt=True,
            tools=self.tools
        )
    
        inputs = self.tokenizer(prompt, return_tensors="pt").to('cuda')

        streamer = AsyncTextIteratorStreamer(self.tokenizer, skip_prompt=True, decode_kwargs={"clean_up_tokenization_spaces": False})

        thread = Thread(target=self.generate, 
                kwargs={"inputs": inputs,
                        "streamer": streamer})
        thread.start()

        total_output = ""
        chunk_buffer = ""

        in_reasoning_block = False
        reasoning_buffer = ""

        async for chunk in streamer:
            print(f"{chunk}", end="")
            total_output += chunk

            # Handle <reasoning> ... </reasoning> parsing
            if "<reasoning>" in chunk:
                in_reasoning_block = True
                reasoning_buffer += chunk.split("<reasoning>", 1)[1]
                continue
            elif "</reasoning>" in chunk and in_reasoning_block:
                reasoning_buffer += chunk.split("</reasoning>", 1)[0]
                yield AIMessageChunk(content=reasoning_buffer.strip())
                in_reasoning_block = False
                reasoning_buffer = ""
                continue
            elif in_reasoning_block:
                reasoning_buffer += chunk
                continue

            # Existing tool call and chunk handling logic
            if "<" in chunk or chunk_buffer != "":
                if chunk_buffer == "":
                    text_to_yield = re.split(r"<", chunk, maxsplit=1)
                    text_to_yield[1] = "<" + text_to_yield[1]
                    if len(text_to_yield) > 1:
                        yield AIMessageChunk(content=text_to_yield[0])
                        chunk = text_to_yield[1]
                
                chunk_buffer += chunk
                continue

            if chunk_buffer == "":
                yield AIMessageChunk(content=chunk)
            elif ">" in chunk:
                if "begin_tool_call" not in chunk_buffer:
                    chunk = chunk_buffer + chunk
                    chunk_buffer = ""
                    yield AIMessageChunk(content=chunk)
        
        # remove special tokens
        retokenized = self.tokenizer(total_output, return_tensors="pt")
        response = self.tokenizer.decode(retokenized["input_ids"][0], skip_special_tokens=True, clean_up_tokenization_spaces=False)

        # Parse tool calls using the flexible method
        tool_calls = self.parse_tool_calls(response)
        
        if tool_calls:
            yield AIMessageChunk(content=" ", tool_calls=tool_calls)

    def convert_to_json(self, messages: list[BaseMessage]) -> list[dict]:
        """Converts a list of Langchain messages to a list of dictionaries that can be easily serialized to JSON."""
        
        json_messages: list[dict] = []

        tool_call_id_to_name = {}

        for message in messages:
            json_message = {}

            if message.type == "system":
                json_message = {
                    "content": message.content,
                    "role": "system"
                }
            elif message.type == "ai":
                json_message = {
                    "content": message.content,
                    "role": "assistant",
                }

                if type(message.content) == list and \
                    type(message.content[0]) == dict and \
                    "text" in message.content[0]:
                    json_message["content"] = message.content[0]["text"]

                if message.tool_calls:
                    json_message["tool_calls"] = []

                    for tool_call in message.tool_calls:
                        tool_call_dict = {
                            "name": tool_call['name'],
                            "arguments": tool_call['args'],
                        }

                        tool_call_id_to_name[tool_call['id']] = tool_call['name']

                        tool_call_dict["arguments"] = tool_call_dict["arguments"]
                        

                        json_message["tool_calls"].append(
                            {
                                "id": tool_call["id"],
                                "type": "function",
                                "function": tool_call_dict
                            }
                        )
            elif message.type == "human":
                json_message = {
                    "content": message.content,
                    "role": "user"
                }
            elif message.type == "tool":
                json_message = {
                    "content": message.content,
                    "role": "tool",
                    "tool_call_id": message.tool_call_id,
                    "name": tool_call_id_to_name[message.tool_call_id]
                }
            
            json_messages.append(json_message)

        return json_messages