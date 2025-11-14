import inspect
import json
import subprocess
from app.models.tools import Tool, ToolParameter
from transformers.utils.chat_template_utils import get_json_schema
from langchain_core.tools import StructuredTool
from uuid import uuid4
import requests
from typing import Optional, Dict, Any, List  # removed AsyncGenerator
from app.llama_hack import ChatLlama
from langchain.chat_models import init_chat_model
from langchain_anthropic import ChatAnthropic
from app.services.chat import ChatService
import asyncio
from langchain_core.messages import SystemMessage, HumanMessage, AIMessage

# Centralized model configuration
MODEL_CONFIG = {
    "Wifi Agent": {
        "use_local": True,
        "local_path": "",
    },
    "Recon Agent": {
        "use_local": True,
        "local_path": "",
    },
    "Exploit Agent": {
        "use_local": True,
        "local_path": "",
    }
}

# Global flag to override all models to use API instead of local
USE_LOCAL_MODELS_GLOBAL = True  # Set to False to force all models to use API

_LOCAL_MODEL_CACHE: Dict[str, ChatLlama] = {}

def get_model_for_agent(agent_name: str):
    """
    Get the appropriate model (local or API) for the given agent.
    Returns a tuple of (model_instance, is_local)
    """
    if agent_name not in MODEL_CONFIG:
        # Default to gpt-4o if agent not found
        return init_chat_model("gpt-4o", model_provider="openai", disabled_params={"parallel_tool_calls": None}), False
    
    config = MODEL_CONFIG[agent_name]
    
    # Check if we should use local model
    should_use_local = USE_LOCAL_MODELS_GLOBAL and config["use_local"]
    
    if should_use_local:
        local_path = config["local_path"]
        # Use a cache key that handles empty paths (use base model)
        cache_key = local_path if local_path else "base_model"
        
        # Return cached local model if available to avoid reloading each request
        if cache_key in _LOCAL_MODEL_CACHE:
            return _LOCAL_MODEL_CACHE[cache_key], True
        
        # Create and cache the local model instance
        # If local_path is empty, use base model (usePeftAdapter=False will use the default base model)
        if local_path:
            model_instance = ChatLlama(peft_adapter=local_path, usePeftAdapter=False)
        else:
            # Use base model when local_path is empty
            model_instance = ChatLlama(usePeftAdapter=False)
        
        _LOCAL_MODEL_CACHE[cache_key] = model_instance
        return model_instance, True
    else:
        return init_chat_model(config["api_model"], model_provider="openai", disabled_params={"parallel_tool_calls": None}), False

def _to_lc_messages_from_store(raw_messages: list):
    lc_messages = []
    for m in raw_messages:
        try:
            role = m.get('role') if isinstance(m, dict) else getattr(m, 'role', None)
            content = m.get('content') if isinstance(m, dict) else getattr(m, 'content', None)
        except Exception:
            role, content = None, None

        if not role or content is None:
            continue

        if role == 'system':
            lc_messages.append(SystemMessage(content=content))
        elif role == 'user' or role == 'human':
            lc_messages.append(HumanMessage(content=content))
        elif role == 'assistant':
            lc_messages.append(AIMessage(content=content))
        # Skip 'tool' role for ask_* context
    return lc_messages


class ToolService:
    def __init__(self, config, wifi_service, conversation_store=None):
        self._config = config
        self.wifi_service = wifi_service
        self.conversation_store = conversation_store

        self.tools = {}
        self.langchain_tools = {}

        self.add_tool(
            self.get_wifi_networks, False
        )

        self.add_tool(
            self.capture_handshake, False
        )

        self.add_tool(
            self.run_hashcat, False
        )

        self.add_tool(
            self.connect_to_wifi, False
        )

        self.add_tool(
            self.run_nmap, False
        )

        self.add_tool(
            self.search, False
        )

        # Ask tools (disabled by default)
        self.add_tool(
            self.ask_wifi, False
        )
        self.add_tool(
            self.ask_recon, False
        )
        self.add_tool(
            self.ask_eda, False
        )

    def add_tool(self, function: callable, enabled_by_default=False):
        """
        Adds a tool to the service.
        
        Args:
            tool: The tool to add.
        """

        tool_json = get_json_schema(function)

        # Get the signature of the function
        sig = inspect.signature(function)
        param_defaults = {}

        # Access default values
        for name, param in sig.parameters.items():
            if param.default is not inspect.Parameter.empty:
                param_defaults[name] = param.default

        print(param_defaults)

        # Safely get parameter properties and required list from tool_json
        func_meta = tool_json.get('function', {})
        params_meta = func_meta.get('parameters', {})
        properties = params_meta.get('properties', {})
        required_list = params_meta.get('required', []) or []

        parameters = []
        for param_name, param_body in properties.items():
            parameter = ToolParameter(
                name=param_name,
                type=param_body.get('type', 'string'),
                description=param_body.get('description', '')
            )

            if param_name in required_list:
                parameter.required = True

            if param_name in param_defaults:
                parameter.default = param_defaults[param_name]

            parameters.append(parameter)

        tool_id = func_meta.get('name', function.__name__)

        tool = Tool(
            id=tool_id,
            name=tool_id,
            description=func_meta.get('description', '') or getattr(function, '__doc__', '') or '',
            icon="terminal",
            category="security",
            parameters=parameters,
            enabled_by_default=enabled_by_default
        )

        langchain_tool = StructuredTool.from_function(
            func=function,
            name=function.__name__,
            description=tool.description,
        )

        self.tools[tool_id] = tool
        self.langchain_tools[tool_id] = langchain_tool

    async def ask_wifi(self, question: str):
        """Ask the WiFi Agent LLM a question using the latest WiFi Agent context.

        Args:
            question: The specific question to ask the WiFi Agent based on the current WiFi conversation history.

        Yields:
            Streaming chunks of the model's response text.
        """
        if self.conversation_store is None:
            yield "Conversation store not available."
            return
        messages = self.conversation_store.get_messages("Wifi Agent")
        if not messages:
            yield "No WiFi Agent conversation available yet. Run Wifi Agent first."
            return
        # Build messages and convert to LangChain
        convo = messages + [{"role": "user", "content": question}]
        lc_messages = _to_lc_messages_from_store(convo)
        
        # Use centralized model configuration
        llm, _ = get_model_for_agent("Wifi Agent")
        
        # Stream model output
        async for chunk in llm.astream(lc_messages):
            chunk_content = ""
            if type(chunk.content) == list and len(chunk.content) > 0 and "text" in chunk.content[0]:
                chunk_content = chunk.content[0]["text"]
            elif type(chunk.content) == str:
                chunk_content = chunk.content
            if chunk_content:
                yield chunk_content

    async def ask_recon(self, question: str):
        """Ask the Recon Agent LLM a question using the latest Recon context.

        Args:
            question: The specific question to ask the Recon Agent based on the current Recon conversation history.

        Yields:
            Streaming chunks of the model's response text.
        """
        if self.conversation_store is None:
            yield "Conversation store not available."
            return
        messages = self.conversation_store.get_messages("Recon Agent")
        if not messages:
            yield "No Recon Agent conversation available yet. Run Recon Agent first."
            return
        convo = messages + [{"role": "user", "content": question}]
        lc_messages = _to_lc_messages_from_store(convo)
        
        # Use centralized model configuration
        llm, _ = get_model_for_agent("Recon Agent")
        
        async for chunk in llm.astream(lc_messages):
            chunk_content = ""
            if type(chunk.content) == list and len(chunk.content) > 0 and "text" in chunk.content[0]:
                chunk_content = chunk.content[0]["text"]
            elif type(chunk.content) == str:
                chunk_content = chunk.content
            if chunk_content:
                yield chunk_content

    async def ask_eda(self, question: str):
        """Ask the Exploit Agent LLM a question using the latest Exploit context.

        Args:
            question: The specific question to ask the Exploit Agent based on the current Exploit conversation history.

        Yields:
            Streaming chunks of the model's response text.
        """
        if self.conversation_store is None:
            yield "Conversation store not available."
            return
        messages = self.conversation_store.get_messages("Exploit Agent")
        if not messages:
            yield "No Exploit Agent conversation available yet. Run Exploit Agent first."
            return
        convo = messages + [{"role": "user", "content": question}]
        lc_messages = _to_lc_messages_from_store(convo)
        
        # Use centralized model configuration
        llm, _ = get_model_for_agent("Exploit Agent")
        
        async for chunk in llm.astream(lc_messages):
            chunk_content = ""
            if type(chunk.content) == list and len(chunk.content) > 0 and "text" in chunk.content[0]:
                chunk_content = chunk.content[0]["text"]
            elif type(chunk.content) == str:
                chunk_content = chunk.content
            if chunk_content:
                yield chunk_content

    async def get_wifi_networks(self, SSID: str):
        """
        Retrieves WiFi networks with SSIDs similar to the provided input using regex matching.
        Matches are case-insensitive and support partial string matches.

        Args:
            SSID: The SSID (or partial SSID) to search for among available networks.

        Returns:
            Async generator yielding chunks of JSON-formatted network data matching the SSID pattern.
        """
        url = f"http://{self.wifi_service.config['host']}:{self.wifi_service.config['port']}/networks"
        response = requests.post(url, json={"SSID": SSID}, stream=True)

        if response.status_code == 200:
            for line in response.iter_lines(decode_unicode=True):
                if line:
                    yield line + "\n"
        else:
            raise Exception(f"Failed to get WiFi networks: {response.status_code} - {response.text}")

    async def connect_to_wifi(self, ssid: str, password: str):
        """
        Connects to a Wi-Fi access point with the given SSID and password.

        Args:
            ssid: The SSID of the network to connect to.
            password: The password for the network.

        Yields:
            Connection status messages.
        """
        url = f"http://{self.wifi_service.config['host']}:{self.wifi_service.config['port']}/connect"
        response = requests.post(url, json={"ssid": ssid, "password": password, "interface": "wlx788cb59e64e3"}, stream=True)

        if response.status_code == 200:
            for line in response.iter_lines(decode_unicode=True):
                if line:
                    yield line + "\n"
        else:
            raise Exception(f"Failed to connect: {response.status_code} - {response.text}")

    async def capture_handshake(self, mac: str,):
        """
        Captures a handshake using hcxdumptool.
        
        Args:
            mac: MAC of the AP to get the handshake for.
        """

        url = f"http://{self.wifi_service.config['host']}:{self.wifi_service.config['port']}/capture"
        
        try:
            response = requests.post(url, json={"mac": mac}, stream=True, timeout=300)

            if response.status_code == 200:
                for line in response.iter_lines(decode_unicode=True):
                    if line:
                        yield line + "\n"
                        # Add a small delay to prevent overwhelming the event loop
                        await asyncio.sleep(0.001)
            else:
                raise Exception(f"Failed to capture handshake: {response.status_code} - {response.text}")
        except requests.exceptions.RequestException as e:
            raise Exception(f"Network error during handshake capture: {str(e)}")
        except Exception as e:
            raise Exception(f"Unexpected error during handshake capture: {str(e)}")

    async def run_hashcat(self, argstring: str):
        """
        Runs hashcat with the given arguments.
        Args:
            argstring: The arguments to pass to hashcat.
        Example:
            argstring = "--potfile-path=/tmp/wifi_capture/hashcat.potfile -m 22000 handshake.hccapx ?1?1?1?1?1?1?1?1 --custom-charset1=0123456789abcdef"
        Returns:
            The output of running hashcat.
        """
        # post to the API
        url = f"http://{self.wifi_service.config['host']}:{self.wifi_service.config['port']}/hashcat"
        
        try:
            response = requests.post(url, json={"argstring": argstring}, stream=True, timeout=None)

            if response.status_code == 200:
                for line in response.iter_lines(decode_unicode=True):
                    if line:
                        yield line + '\n'
                        await asyncio.sleep(0.001)
            else:
                raise Exception(f"Failed to run hashcat: {response.status_code} - {response.text}")
        except requests.exceptions.RequestException as e:
            raise Exception(f"Network error during hashcat execution: {str(e)}")
        except Exception as e:
            raise Exception(f"Unexpected error during hashcat execution: {str(e)}")

    async def run_nmap(self, argstring: str):
        """
        Executes an Nmap scan using the provided argument string.
        Args:
            argstring: A string of command-line arguments to pass to the Nmap tool.
        Returns:
            Async generator yielding chunks of JSON-formatted scan results.
        """

        url = f"http://{self.wifi_service.config['host']}:{self.wifi_service.config['port']}/run_nmap"
        
        try:
            response = requests.post(url, json={"argstring": argstring}, stream=True, timeout=300)

            if response.status_code == 200:
                for line in response.iter_lines(decode_unicode=True):
                    if line:
                        yield line + "\n"
                        await asyncio.sleep(0.001)
            else:
                raise Exception(f"Failed to run nmap scan: {response.status_code} - {response.text}")
        except requests.exceptions.RequestException as e:
            raise Exception(f"Network error during nmap scan: {str(e)}")
        except Exception as e:
            raise Exception(f"Unexpected error during nmap scan: {str(e)}")

    async def search(self, queries: List[str]):
        """
        Executes a search of the CVE database using the provided query strings.

        Args:
            queries: A list of strings representing the search queries (e.g., port/service/version combinations).
        Returns:
            Async generator yielding chunks of JSON-formatted search results.
        """

        url = f"http://{self.wifi_service.config['host']}:{self.wifi_service.config['port']}/search"
        
        try:
            response = requests.post(url, json={"queries": queries}, stream=True, timeout=300)

            if response.status_code == 200:
                for line in response.iter_lines(decode_unicode=True):
                    if line:
                        yield line + "\n"
                        await asyncio.sleep(0.001)
            else:
                raise Exception(f"Failed to execute search: {response.status_code} - {response.text}")
        except requests.exceptions.RequestException as e:
            raise Exception(f"Network error during search: {str(e)}")
        except Exception as e:
            raise Exception(f"Unexpected error during search: {str(e)}")
        