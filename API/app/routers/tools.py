from fastapi import APIRouter, Depends, HTTPException, status
from typing import Annotated, List, Any
import logging
from app.models.tools import Tool
from app.services.tools import ToolService

from dependency_injector.wiring import inject, Provide
from app.application_container import ApplicationContainer

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/")
@inject
async def get_available_tools(
    tool_service: ToolService = Depends(Provide[ApplicationContainer.tool_service])
):
    print(f"DI created tool_service: {type(tool_service)}")
    return list(tool_service.tools.values())

@inject
@router.get("/{tool_id}")
async def get_tool(
    tool_id: str,
    tool_service: ToolService = Depends(Provide[ApplicationContainer.tool_service]),
):
    """Get a specific tool by ID"""
    tool = tool_service.tools.get(tool_id)
    if not tool:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Tool not found"
        )
    return tool