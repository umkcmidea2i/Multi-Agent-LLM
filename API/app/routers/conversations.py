import os
import json
import datetime
from pathlib import Path
from typing import List, Optional
from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

router = APIRouter()

# Create storage directory if it doesn't exist
STORAGE_PATH = Path("./storage/conversations")
STORAGE_PATH.mkdir(parents=True, exist_ok=True)

# Models
class ConversationSaveRequest(BaseModel):
    title: str
    data: str  # JSONL data

class ConversationMetadata(BaseModel):
    id: str
    title: str
    createdAt: str

class ConversationData(BaseModel):
    id: str
    title: str
    createdAt: str
    data: str  # JSONL data

class ConversationSaveResponse(BaseModel):
    id: str

# Helper functions
def save_conversation_to_file(conversation_id: str, title: str, data: str) -> None:
    """Save conversation data to a JSONL file"""
    file_path = STORAGE_PATH / f"{conversation_id}.jsonl"
    
    # Save the raw JSONL data
    with open(file_path, "w") as f:
        f.write(data)
    
    # Save metadata in a separate JSON file
    metadata_path = STORAGE_PATH / f"{conversation_id}.meta.json"
    metadata = {
        "id": conversation_id,
        "title": title,
        "createdAt": datetime.datetime.now().isoformat()
    }
    
    with open(metadata_path, "w") as f:
        json.dump(metadata, f)

def get_conversation_list() -> List[ConversationMetadata]:
    """Get a list of all saved conversations"""
    conversations = []
    
    # Find all .meta.json files
    for file_path in STORAGE_PATH.glob("*.meta.json"):
        try:
            with open(file_path, "r") as f:
                metadata = json.load(f)
                conversations.append(ConversationMetadata(**metadata))
        except Exception as e:
            logger.error(f"Error reading metadata file {file_path}: {e}")
    
    # Sort by creation date (newest first)
    return sorted(conversations, key=lambda x: x.createdAt, reverse=True)

def get_conversation_data(conversation_id: str) -> Optional[ConversationData]:
    """Get the data for a specific conversation"""
    # Check if files exist
    jsonl_path = STORAGE_PATH / f"{conversation_id}.jsonl"
    meta_path = STORAGE_PATH / f"{conversation_id}.meta.json"
    
    if not jsonl_path.exists() or not meta_path.exists():
        return None
    
    try:
        # Read metadata
        with open(meta_path, "r") as f:
            metadata = json.load(f)
        
        # Read JSONL data
        with open(jsonl_path, "r") as f:
            data = f.read()
        
        return ConversationData(
            id=metadata["id"],
            title=metadata["title"],
            createdAt=metadata["createdAt"],
            data=data
        )
    except Exception as e:
        logger.error(f"Error reading conversation {conversation_id}: {e}")
        return None

def delete_conversation_files(conversation_id: str) -> bool:
    """Delete conversation files"""
    jsonl_path = STORAGE_PATH / f"{conversation_id}.jsonl"
    meta_path = STORAGE_PATH / f"{conversation_id}.meta.json"
    
    success = True
    
    # Delete JSONL file
    if jsonl_path.exists():
        try:
            jsonl_path.unlink()
        except Exception as e:
            logger.error(f"Error deleting JSONL file {jsonl_path}: {e}")
            success = False
    
    # Delete metadata file
    if meta_path.exists():
        try:
            meta_path.unlink()
        except Exception as e:
            logger.error(f"Error deleting metadata file {meta_path}: {e}")
            success = False
    
    return success

# Endpoints
@router.post("", response_model=ConversationSaveResponse, status_code=status.HTTP_201_CREATED)
async def save_conversation(request: ConversationSaveRequest):
    """Save a conversation"""
    # Generate a unique ID
    conversation_id = f"conv_{datetime.datetime.now().strftime('%Y%m%d%H%M%S')}_{os.urandom(4).hex()}"
    
    try:
        save_conversation_to_file(conversation_id, request.title, request.data)
        return ConversationSaveResponse(id=conversation_id)
    except Exception as e:
        logger.error(f"Error saving conversation: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to save conversation: {str(e)}"
        )

@router.get("", response_model=List[ConversationMetadata])
async def list_conversations():
    """List all saved conversations"""
    try:
        return get_conversation_list()
    except Exception as e:
        logger.error(f"Error listing conversations: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to list conversations: {str(e)}"
        )

@router.get("/{conversation_id}", response_model=ConversationData)
async def get_conversation(conversation_id: str):
    """Get a specific conversation by ID"""
    conversation = get_conversation_data(conversation_id)
    
    if not conversation:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Conversation with ID {conversation_id} not found"
        )
    
    return conversation

@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(conversation_id: str):
    """Delete a conversation"""
    # Check if conversation exists
    conversation = get_conversation_data(conversation_id)
    
    if not conversation:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Conversation with ID {conversation_id} not found"
        )
    
    # Delete the files
    success = delete_conversation_files(conversation_id)
    
    if not success:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to delete conversation {conversation_id}"
        )
    
    # No content response
    return None