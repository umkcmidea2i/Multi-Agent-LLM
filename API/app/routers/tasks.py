from typing import Annotated
from fastapi import APIRouter, HTTPException, status, Depends

from app.application_container import ApplicationContainer
from dependency_injector.wiring import inject, Provide
from app.services.tasks import TaskService

router = APIRouter()

@router.get("/")
@inject
async def list_tasks(
    task_service: Annotated[TaskService, Depends(Provide[ApplicationContainer.task_service])],
):
    """List all available tasks"""

    return task_service.get_tasks()


@router.get("/{task_name}")
@inject
async def get_task(
    task_name: str,
    task_service: Annotated[TaskService, Depends(Provide[ApplicationContainer.task_service])]
):
    """Get a specific task by name"""
    
    try:
        task = task_service.get_task(task_name)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Task with name {task_name} not found"
        )
    
    return task



# TODO: return task output/results
@router.post("/{task_name}/{action_id}")
@inject
async def run_action(
    task_name: str,
    action_id: str,
    task_service: Annotated[TaskService, Depends(Provide[ApplicationContainer.task_service])]
):
    """Run an action from a specific task"""

    try:
        task = task_service.get_task(task_name)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Task with name {task_name} not found"
        )

    action = next(
        (action for action in task.actions if action['name'] == action_id), None
    )

    if action is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Action with ID {action_id} not found in task {task_name}"
        )
    
    # Call the action function
    output = action['action']()

    return {
        "output": output
    }