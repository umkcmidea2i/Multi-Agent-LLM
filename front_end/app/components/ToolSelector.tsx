import React, { useState, useEffect } from 'react';
import { Tool, fetchAvailableTools } from '../toolsApi';
import './ToolSelector.css';

interface ToolSelectorProps {
  activeTools: string[];
  onToolSelectionChange: (activeToolIds: string[]) => void;
  isOpen: boolean;
  onClose: () => void;
  selectedPrompt: string;
}

const ToolSelector: React.FC<ToolSelectorProps> = ({
  activeTools,
  onToolSelectionChange,
  isOpen,
  onClose,
  selectedPrompt,
}) => {
  const [tools, setTools] = useState<Tool[]>([]);
  const [toolStates, setToolStates] = useState<{ [key: string]: boolean }>({}); // Store the state of each tool
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      const loadTools = async () => {
        try {
          setIsLoading(true);
          setError(null);
          const fetchedTools = await fetchAvailableTools();
          setTools(fetchedTools);

          // Initialize the tool states for all tools
          const initialToolStates: { [key: string]: boolean } = {};
          fetchedTools.forEach(tool => {
            initialToolStates[tool.id] = activeTools.includes(tool.id); // Default to activeTools state
          });
          setToolStates(initialToolStates);
        } catch (err) {
          console.error('Error loading tools:', err);
          setError('Failed to load available tools. Please try again.');
        } finally {
          setIsLoading(false);
        }
      };

      loadTools();

      // Only update tool states if the prompt changed
      if (selectedPrompt !== lastPrompt) {
        setLastPrompt(selectedPrompt);
      }
    }
  }, [isOpen, selectedPrompt, activeTools, lastPrompt]);

  const handleClickOutside = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).classList.contains('overlay')) {
      onClose();
    }
  };

  const handleToolToggle = (e: React.ChangeEvent<HTMLInputElement>, toolId: string) => {
    e.stopPropagation();
    setToolStates((prevState) => ({
      ...prevState,
      [toolId]: !prevState[toolId], // Toggle the state of the clicked tool
    }));
  };

  const handleApply = () => {
    const selectedToolIds = Object.keys(toolStates).filter((toolId) => toolStates[toolId]);
    onToolSelectionChange(selectedToolIds); // Send the selected tool IDs
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="overlay" onClick={handleClickOutside}>
      <div className="editor-container" onClick={(e) => e.stopPropagation()}>
        <h2 className="editor-title">Select Active Tools</h2>

        {selectedPrompt && (
          <div className="selected-prompt-info">
            <strong>Selected Prompt:</strong>
            <div className="selected-prompt-text">{selectedPrompt}</div>
          </div>
        )}

        {isLoading ? (
          <div className="loading-message">Loading available tools...</div>
        ) : error ? (
          <div className="error-message">{error}</div>
        ) : (
          <>
            <p>
              Select the tools that you want to make available to the assistant. Only selected tools
              will be accessible during the conversation.
            </p>
            <div className="tools-list">
            {tools.map((tool) => (
              <div
                key={tool.id}
                className={`tool-item ${toolStates[tool.id] ? 'selected' : ''}`} // Check if the tool is selected using toolStates
              >
                <div className="tool-item-content">
                  <div
                    className="tool-checkbox-container"
                    onClick={(e) => e.stopPropagation()} // Prevents checkbox click from propagating
                  >
                    <input
                      type="checkbox"
                      checked={toolStates[tool.id] || false} // Get the checked state from toolStates
                      onChange={(e) => handleToolToggle(e, tool.id)} // Update the state when the checkbox is toggled
                      id={`checkbox-${tool.id}`}
                    />
                  </div>
                  <div className="tool-label-container">
                    <div className="tool-label-wrapper">
                      <label htmlFor={`checkbox-${tool.id}`} className="tool-label">
                        {tool.name} {/* Tool label here */}
                      </label>
                      <span
                        className={`tool-category ${
                          tool.category === 'security'
                            ? 'category-security'
                            : tool.category === 'network'
                            ? 'category-network'
                            : tool.category === 'web'
                            ? 'category-web'
                            : 'category-default'
                        }`}
                      >
                        {tool.category} {/* Category of the tool */}
                      </span>
                    </div>
                    <div className="tool-description">{tool.description}</div> {/* Tool description */}
                  </div>
                </div>
              </div>
            ))}

              {tools.length === 0 && <div className="no-tools">No tools available</div>}
            </div>
          </>
        )}

        <div className="button-container">
          <button onClick={onClose} className="cancel-button">
            Cancel
          </button>
          <button onClick={handleApply} className="save-button" disabled={isLoading}>
            Apply
          </button>
        </div>
      </div>
    </div>
  );
};

export default ToolSelector;
