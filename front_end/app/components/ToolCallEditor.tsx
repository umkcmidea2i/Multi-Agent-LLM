import React, { useState, useEffect, useRef } from 'react';
import { ToolCall } from '../types';
import './ToolCallEditor.css';

interface ToolCallEditorProps {
  toolCalls: ToolCall[];
  onSave: (editedToolCalls: ToolCall[]) => void;
  onCancel: () => void;
}

const ToolCallEditor: React.FC<ToolCallEditorProps> = ({ 
  toolCalls, 
  onSave, 
  onCancel 
}) => {
  // Create a copy of the tool calls for editing
  const [editedToolCalls, setEditedToolCalls] = useState<ToolCall[]>(() => 
    toolCalls.map(call => ({
      ...call,
      function: {
        ...call.function,
        arguments: typeof call.function.arguments === 'string' 
          ? call.function.arguments 
          : JSON.stringify(call.function.arguments, null, 2)
      }
    }))
  );

  const overlayRef = useRef<HTMLDivElement>(null);

  // Handle clicking outside the editor to cancel
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (overlayRef.current && !overlayRef.current.contains(event.target as Node)) {
        onCancel();
      }
    };

    // Add listener with a delay to prevent immediate closing
    const timeoutId = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
    }, 100);

    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [onCancel]);

  // Update a tool call's function name
  const handleFunctionNameChange = (index: number, newName: string) => {
    const newToolCalls = [...editedToolCalls];
    newToolCalls[index] = {
      ...newToolCalls[index],
      function: {
        ...newToolCalls[index].function,
        name: newName
      }
    };
    setEditedToolCalls(newToolCalls);
  };

  // Update a tool call's arguments
  const handleArgumentsChange = (index: number, newArguments: string) => {
    const newToolCalls = [...editedToolCalls];
    newToolCalls[index] = {
      ...newToolCalls[index],
      function: {
        ...newToolCalls[index].function,
        arguments: newArguments
      }
    };
    setEditedToolCalls(newToolCalls);
  };

  // Save the edited tool calls
  const handleSave = () => {
    // Process arguments - try to parse JSON, but fall back to string if needed
    const processedToolCalls = editedToolCalls.map(call => {
      let processedArgs = call.function.arguments;
      
      if (typeof processedArgs === 'string') {
        try {
          // Try to parse as JSON if it looks like JSON
          if (processedArgs.trim().startsWith('{') || processedArgs.trim().startsWith('[')) {
            processedArgs = JSON.parse(processedArgs);
          }
        } catch (e) {
          // If parsing fails, keep as string
          console.log('Failed to parse arguments as JSON, keeping as string');
        }
      }
      
      return {
        ...call,
        function: {
          ...call.function,
          arguments: processedArgs
        }
      };
    });
    
    onSave(processedToolCalls);
  };

  return (
    <div className="overlay">
      <div ref={overlayRef} className="editor-container">
        <h2 className="editor-title">Edit Tool Calls</h2>
        
        {editedToolCalls.map((toolCall, index) => (
          <div key={toolCall.id} className="tool-call-item">
            <div className="input-group">
              <label className="input-label">Function Name:</label>
              <input
                type="text"
                value={toolCall.function.name}
                onChange={(e) => handleFunctionNameChange(index, e.target.value)}
                className="text-input"
              />
            </div>
            
            <div>
              <label className="input-label">Arguments:</label>
              <textarea
                value={typeof toolCall.function.arguments === 'string' 
                  ? toolCall.function.arguments 
                  : JSON.stringify(toolCall.function.arguments, null, 2)}
                onChange={(e) => handleArgumentsChange(index, e.target.value)}
                className="arguments-textarea"
              />
              <div className="help-text">
                For JSON arguments, ensure proper formatting. Example: {"{ \"key\": \"value\" }"}
              </div>
            </div>
          </div>
        ))}
        
        <div className="button-container">
          <button
            onClick={onCancel}
            className="cancel-button"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="save-button"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
};

export default ToolCallEditor;