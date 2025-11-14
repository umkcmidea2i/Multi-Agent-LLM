import os
from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from typing import Annotated, Dict, List, Optional, Union
import asyncio
import json
import logging
from langchain_openai import ChatOpenAI
from langchain_anthropic import ChatAnthropic
from langchain_core.messages import SystemMessage, AIMessage, HumanMessage, ToolMessage
import langchain_core.messages

from app.application_container import ApplicationContainer
from dependency_injector.wiring import Provide, inject

from app.llama_hack import ChatLlama
from app.services import chat

# llama = ChatLlama()

logging.basicConfig(level=logging.INFO)

router = APIRouter()

class FunctionCall(BaseModel):
    name: str
    arguments: Union[str, Dict]

class ToolCall(BaseModel):
    id: Optional[str] = Field(default_factory=lambda: "tool-call-1")
    type: Optional[str] = "function"
    function: FunctionCall

class ChatMessage(BaseModel):
    role: str
    content: str
    tool_calls: Optional[List[ToolCall]] = None
    tool_call_id: Optional[str] = None
    
class ChatCompletionPostRequest(BaseModel):
    messages: List[ChatMessage]
    model: Optional[str] = "llama"
    temperature: Optional[float] = 1.0
    active_tools: Optional[List[str]] = []


@router.post("/completions")
@inject
async def completions(
    chat_service: Annotated[chat.ChatService, Depends(Provide[ApplicationContainer.chat_service])],
    
    chat_completion: ChatCompletionPostRequest):
    messages = []
    logging.info(f"Chat completion request with {len(chat_completion.messages)} messages and {len(chat_completion.active_tools)} active tools")
    return StreamingResponse(chat_service.completion(
        messages=chat_completion.messages,
        model=chat_completion.model,
        active_tools=chat_completion.active_tools,
        temperature=chat_completion.temperature
    ), media_type="text/plain")