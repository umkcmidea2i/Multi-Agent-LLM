from fastapi import APIRouter, HTTPException, status, Depends
from pydantic import BaseModel
from typing import List, Dict, Optional


from app.services.tasks import TaskService

from app.application_container import ApplicationContainer
from dependency_injector.wiring import inject, Provide


router = APIRouter()

class VariableButton(BaseModel):
    name: str
    action: str

# Models for system prompts
class PromptVariable(BaseModel):
    name: str
    defaultValue: str
    description: str

class SystemPromptTemplate(BaseModel):
    id: str
    name: str
    template: str
    description: str
    variables: List[PromptVariable]
    actions: Optional[List[VariableButton]]

SYSTEM_PROMPTS = []

@router.get("/system-prompts", response_model=List[SystemPromptTemplate])
async def get_system_prompts(
    task_service: TaskService = Depends(Provide[ApplicationContainer.task_service])
):
    """Get all available system prompt templates"""
    for task in task_service.task_registry.values():

        print('\n\n\n')
        print(type(task.actions))
        print('\n\n\n')

        SYSTEM_PROMPTS.append({
            "id": task.id,
            "name": task.name,
            "description": task.description,
            "template": task.system_prompt,
            "variables": task.variables,
            "actions": [task.actions]
        })
    return SYSTEM_PROMPTS

@router.get("/system-prompts/{prompt_id}", response_model=SystemPromptTemplate)
async def get_system_prompt(prompt_id: str):
    """Get a specific system prompt template by ID"""
    for prompt in SYSTEM_PROMPTS:
        if prompt["id"] == prompt_id:
            return prompt
    
    raise HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail=f"System prompt with ID {prompt_id} not found"
    )