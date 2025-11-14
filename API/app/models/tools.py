from pydantic import BaseModel
from typing import List, Optional, Any 

class ToolParameter(BaseModel):
    name: str
    type: str
    description: str
    required: bool = True
    default: Optional[Any] = None
    enum: Optional[List[Any]] = None

class Tool(BaseModel):
    id: str
    name: str
    description: str
    icon: Optional[str] = None
    category: str
    parameters: List[ToolParameter] = []
    enabled_by_default: bool = False
