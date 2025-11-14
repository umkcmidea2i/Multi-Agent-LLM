// PromptSelector.tsx
import React, { useState, useEffect, forwardRef, useImperativeHandle } from 'react';
import { useTreeContext } from '../TreeContext';
import { API_ENDPOINTS, TaskTemplate, VariableButton } from '../constants';
import { fetchTasks, formatTasks, getDefaultVariables } from '../systemPromptsApi';
import { MessageNode } from '../types';
import './PromptSelector.css';
import { taskPostRequest } from './tasksApi';

interface PromptSelectorProps {
  onSelectPrompt: (formattedPrompt: string) => void;
  isOpen: boolean;
  onClose: () => void;
}

// Define the ref interface for external access
export interface PromptSelectorRef {
  applyPromptProgrammatically: (promptId?: string, customVariables?: Record<string, string>) => { success: boolean; error?: string; promptName?: string; appliedVariables?: Record<string, string> };
  setVariablesProgrammatically: (newVariables: Record<string, string>) => void;
  applyCustomPrompt: (promptId: string, customVariables: Record<string, string>, autoClose?: boolean) => { success: boolean; error?: string; promptName?: string; appliedVariables?: Record<string, string> };
  getCurrentVariables: () => Record<string, string>;
  getAvailablePrompts: () => TaskTemplate[];
}

const PromptSelector = forwardRef<PromptSelectorRef, PromptSelectorProps>(({
  onSelectPrompt,
  isOpen,
  onClose
}, ref) => {
  const { root, selectedNode, addNode } = useTreeContext();
  const [prompts, setPrompts] = useState<TaskTemplate[]>([]);
  const [selectedPromptId, setSelectedPromptId] = useState<string>('');
  const [variables, setVariables] = useState<Record<string, string>>({});
  const [formattedPrompt, setFormattedPrompt] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isManualEntry, setIsManualEntry] = useState<boolean>(false);

  const checkForExistingSystemPrompt = (node: MessageNode, content: string): boolean => {
    const normalized = content.trim();
    if (
      node.content.role === 'system' &&
      node.content.content.trim() === normalized &&
      node.id !== selectedNode.id
    ) return true;

    return node.children.some((child: MessageNode) =>
      checkForExistingSystemPrompt(child, normalized)
    );
  };

  // Original handleApply function
  const handleApply = () => {
    try {
      const normalizedPrompt = formattedPrompt.trim();
      if (!normalizedPrompt) return alert('Please enter a valid system prompt');
      if (checkForExistingSystemPrompt(root, normalizedPrompt))
        return alert('This system prompt already exists in the conversation!');

      const newSystemNode = {
        role: 'system' as const,
        content: normalizedPrompt,
        tool_calls: [],
      };
      addNode(newSystemNode, root.id);

      // Send only the task name to the Toolbar component
      const selectedPromptName = prompts.find(p => p.id === selectedPromptId)?.name || '';
      onSelectPrompt(selectedPromptName);  // Pass the task name here
      onClose();
    } catch (error) {
      console.error('Error applying system prompt:', error);
      alert('Failed to apply system prompt. Please try again.');
    }
  };

  // NEW: Programmatic apply function
  const applyPromptProgrammatically = (
    promptId?: string, 
    customVariables?: Record<string, string>
  ) => {
    try {
      // Use provided promptId or fall back to currently selected
      const targetPromptId = promptId || selectedPromptId;
      const targetPrompt = prompts.find(p => p.id === targetPromptId);
      
      if (!targetPrompt) {
        throw new Error(`Prompt with ID ${targetPromptId} not found`);
      }

      // Use custom variables or current variables
      const targetVariables = customVariables || variables;
      
      // Format the prompt with the variables
      const targetFormattedPrompt = formatTasks(targetPrompt, targetVariables);
      const normalizedPrompt = targetFormattedPrompt.trim();
      
      if (!normalizedPrompt) {
        throw new Error('Generated prompt is empty');
      }
      
      if (checkForExistingSystemPrompt(root, normalizedPrompt)) {
        throw new Error('This system prompt already exists in the conversation!');
      }

      const newSystemNode = {
        role: 'system' as const,
        content: normalizedPrompt,
        tool_calls: [],
      };
      
      addNode(newSystemNode, root.id);
      
      // Send the task name to Toolbar component
      const selectedPromptName = targetPrompt.name || '';
      onSelectPrompt(selectedPromptName);
      
      return {
        success: true,
        promptName: selectedPromptName,
        appliedVariables: targetVariables
      };
      
    } catch (error) {
      console.error('Error applying system prompt programmatically:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error occurred'
      };
    }
  };

  // NEW: Set variables programmatically
  const setVariablesProgrammatically = (newVariables: Record<string, string>) => {
    setVariables(prev => ({
      ...prev,
      ...newVariables
    }));
  };

  // NEW: Apply with custom prompt and variables in one call
  const applyCustomPrompt = (
    promptId: string,
    customVariables: Record<string, string>,
    autoClose: boolean = true
  ) => {
    const result = applyPromptProgrammatically(promptId, customVariables);
    if (result.success && autoClose) {
      onClose();
    }
    return result;
  };

  // NEW: Get current variables
  const getCurrentVariables = () => variables;

  // NEW: Get available prompts
  const getAvailablePrompts = () => prompts;

  // Expose functions to parent components via ref
  useImperativeHandle(ref, () => ({
    applyPromptProgrammatically,
    setVariablesProgrammatically,
    applyCustomPrompt,
    getCurrentVariables,
    getAvailablePrompts
  }));

  useEffect(() => {
    // Load prompts when component mounts OR when opened
    // This ensures prompts are available for programmatic use even when not visually open
    const loadPrompts = async () => {
      try {
        setIsLoading(true);
        setError(null);
        const fetchedPrompts = await fetchTasks();
        setPrompts(fetchedPrompts);
        if (fetchedPrompts.length > 0) {
          setSelectedPromptId(fetchedPrompts[0].id);
          const defaultVars = getDefaultVariables(fetchedPrompts[0]);
          setVariables(defaultVars);
          setFormattedPrompt(formatTasks(fetchedPrompts[0], defaultVars));
        }
      } catch (err) {
        console.error('Error Tasks:', err);
        setError('Failed to load system prompts. Please try again or enter a prompt manually.');
        setIsManualEntry(true);
      } finally {
        setIsLoading(false);
      }
    };

    // Load prompts immediately when component mounts (for programmatic access)
    // and also when opened for UI use
    if (prompts.length === 0) {
      loadPrompts();
    }
  }, [isOpen, prompts.length]);

  useEffect(() => {
    if (isManualEntry || !selectedPromptId || prompts.length === 0) return;
    const selectedPrompt = prompts.find(p => p.id === selectedPromptId);
    if (selectedPrompt) {
      const defaultVars = getDefaultVariables(selectedPrompt);
      setVariables(defaultVars);
      setFormattedPrompt(formatTasks(selectedPrompt, defaultVars));
    }
  }, [selectedPromptId, prompts, isManualEntry]);

  useEffect(() => {
    if (isManualEntry || !selectedPromptId || prompts.length === 0) return;
    const selectedPrompt = prompts.find(p => p.id === selectedPromptId);
    if (selectedPrompt) {
      setFormattedPrompt(formatTasks(selectedPrompt, variables));
    }
  }, [variables, selectedPromptId, prompts, isManualEntry]);

  // Updated useEffect to handle both Escape and Enter keys
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }

      if (e.key === 'Enter' && isOpen) {
        e.preventDefault(); // prevent form submission or default behavior
        handleApply();
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, handleApply, onClose]);

  const handleClickOutside = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).classList.contains('overlay')) onClose();
  };

  const handleVariableButtonClick = (action: string) => {
    try {
      taskPostRequest(`${API_ENDPOINTS.TASKS}/${selectedPromptId}/${action}`, '');
    } catch (error) {
      console.error('Error applying system prompt:', error);
    }
  };

  const currentPrompt = prompts.find(p => p.id === selectedPromptId);
  const actions = currentPrompt?.actions
    ? Array.isArray(currentPrompt.actions)
      ? currentPrompt.actions
      : [currentPrompt.actions]
    : [] as VariableButton[];

  if (!isOpen) return null;

  return (
    <div className="overlay" onClick={handleClickOutside}>
      <div className="editor-container" onClick={(e) => e.stopPropagation()}>
        <h2 className="editor-title">Choose Task</h2>
        {isLoading ? (
          <div className="loading-message">Loading Available Tasks...</div>
        ) : (
          <>
            {error && <div className="error-message">{error}</div>}

            {!isManualEntry && prompts.length > 0 && (
              <div className="prompt-template-selection">
                <label className="input-label">Prompt Template:</label>
                <select
                  value={selectedPromptId}
                  onChange={(e) => setSelectedPromptId(e.target.value)}
                  className="text-input"
                >
                  {prompts.map((prompt) => (
                    <option key={prompt.id} value={prompt.id}>
                      {prompt.name}
                    </option>
                  ))}
                </select>
                <div className="description">{currentPrompt?.description}</div>
              </div>
            )}

            {currentPrompt?.variables && currentPrompt.variables.length > 0 && (
              <div className="variables-section">
                <h3 className="section-title">Variables</h3>
                {currentPrompt.variables.map((variable) => (
                  <div key={variable.name} className="variable-entry">
                    <label className="input-label">{variable.name}:</label>
                    <div className="input-with-buttons">
                      <input
                        type="text"
                        value={variables[variable.name] || ''}
                        onChange={(e) =>
                          setVariables((prev) => ({
                            ...prev,
                            [variable.name]: e.target.value,
                          }))
                        }
                        className="text-input"
                      />
                      <div className="help-text">{variable.description}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {actions.length > 0 && (
              <div className="actions-section">
                <h3 className="section-title">Actions</h3>
                {actions.map((actionButton, index) => (
                  <button
                    key={`${actionButton.action}-${index}`}
                    onClick={() => handleVariableButtonClick(actionButton.action)}
                    className="action-button"
                  >
                    {actionButton.action}
                  </button>
                ))}
              </div>
            )}

            <div className="button-container">
              <button onClick={onClose} className="cancel-button">Cancel</button>
              <button
                onClick={handleApply}
                className="save-button"
                disabled={!formattedPrompt.trim()}
              >
                Apply Prompt
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
});

PromptSelector.displayName = 'PromptSelector';

export default PromptSelector;