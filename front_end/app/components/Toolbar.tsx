import React, { useState } from 'react';
import { useTreeContext } from '../TreeContext';
import { MessageNode } from '../types';
import { saveConversation, loadConversation } from '../conversationApi';
import { exportTreeToJSONL, importJSONLToTree, selectAndReadFile, downloadAsFile } from '../jsonlImportExport';
import SaveDialog from './SaveDialog';
import LoadDialog from './LoadDialog';
import PromptSelector from './PromptSelector';
import ToolSelector from './ToolSelector';
import './Toolbar.css';  // Import the CSS file
import { useEffect } from 'react';  // Already imported
import { fetchTasks, getDefaultVariables, formatTasks } from '../systemPromptsApi';
import { TaskTemplate } from '../constants';


interface ToolbarProps {
  onLoadConversation: (root: MessageNode) => void;
  onChangeSystemPrompt: (newPrompt: string) => void;
}

const Toolbar: React.FC<ToolbarProps> = ({ onLoadConversation, onChangeSystemPrompt }) => {
  const { root, activeTools, setActiveTools, selectedNode, selectedPrompt, setSelectedPrompt } = useTreeContext();
  const isRootSelected = selectedNode.id === root.id;

  const [showSaveDialog, setShowSaveDialog] = useState(false);
  const [showLoadDialog, setShowLoadDialog] = useState(false);
  const [showPromptSelector, setShowPromptSelector] = useState(false);
  const [showToolSelector, setShowToolSelector] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState<{ type: 'success' | 'error', message: string } | null>(null);

  useEffect(() => {
    const loadDefaultPrompt = async () => {
      try {
        const tasks: TaskTemplate[] = await fetchTasks();
        if (tasks.length > 0) {
          const defaultPrompt = tasks[0];
          setSelectedPrompt(defaultPrompt.name); // Set in Toolbar
          onChangeSystemPrompt(defaultPrompt.name); // Notify parent
          const enabledTools = getEnabledToolsForPrompt(defaultPrompt.name);
          setActiveTools(enabledTools, defaultPrompt.name); // Explicitly pass agent type
  
          console.log('Auto-loaded default prompt:', defaultPrompt.name);
        }
      } catch (error) {
        console.error('Failed to auto-load default task prompt:', error);
      }
    };
  
    loadDefaultPrompt();
  }, []);

  const handleSave = async (title: string) => {
    try {
      setIsLoading(true);
      await saveConversation(root, title);
      setStatus({ type: 'success', message: 'Conversation saved successfully!' });
      setTimeout(() => setStatus(null), 3000); // Clear message after 3 seconds
    } catch (error) {
      console.error('Error saving conversation:', error);
      setStatus({ type: 'error', message: 'Failed to save conversation. Please try again.' });
    } finally {
      setIsLoading(false);
      setShowSaveDialog(false);
    }
  };

  const handleLoad = async (id: string) => {
    try {
      setIsLoading(true);
      const loadedRoot = await loadConversation(id);
      onLoadConversation(loadedRoot);
      setStatus({ type: 'success', message: 'Conversation loaded successfully!' });
      setTimeout(() => setStatus(null), 3000); // Clear message after 3 seconds
    } catch (error) {
      console.error('Error loading conversation:', error);
      setStatus({ type: 'error', message: 'Failed to load conversation. Please try again.' });
    } finally {
      setIsLoading(false);
      setShowLoadDialog(false);
    }
  };

  const handleSelectPrompt = (taskName: string) => {
    setSelectedPrompt(taskName); // Set in context
    onChangeSystemPrompt(taskName); // Pass the task name up to the parent component
    // Log the task name to verify
    console.log('Selected Prompt in Toolbar:', taskName);
    const enabledTools = getEnabledToolsForPrompt(taskName);
    setActiveTools(enabledTools, taskName); // Explicitly pass the agent type to avoid race conditions
    setStatus({ type: 'success', message: 'System prompt and tools updated!' });
    setTimeout(() => setStatus(null), 3000);
  };

  const getEnabledToolsForPrompt = (prompt: string): string[] => {
    switch (prompt) {
      case 'Wifi Agent':
        return ['capture_handshake', 'run_hashcat', 'get_wifi_networks'];
      case 'Recon Agent':
        return ['run_nmap', 'connect_to_wifi', 'ask_wifi', 'ask_eda'];
      case 'Exploit Agent':
        return ['search', 'ask_wifi', 'ask_recon'];
      default:
        return [];
    }
  };
  
  const handleToolSelectionChange = (newActiveTools: string[]) => {
    setActiveTools(newActiveTools);
    setStatus({ type: 'success', message: 'Active tools updated successfully!' });
    setTimeout(() => setStatus(null), 3000);
  };

  // JSONL Export Handler
  const handleExportJSONL = async () => {
    try {
      setIsLoading(true);
      const jsonlContent = exportTreeToJSONL(root);
      const filename = `conversation_export_${new Date().toISOString().slice(0, 10)}.jsonl`;
      downloadAsFile(jsonlContent, filename);
      setStatus({ type: 'success', message: 'Conversation exported successfully!' });
      setTimeout(() => setStatus(null), 3000);
    } catch (error) {
      console.error('Error exporting conversation:', error);
      setStatus({ type: 'error', message: 'Failed to export conversation. Please try again.' });
    } finally {
      setIsLoading(false);
    }
  };

  // JSONL Import Handler
  const handleImportJSONL = async () => {
    try {
      setIsLoading(true);
      const fileContent = await selectAndReadFile();
      const importedRoot = importJSONLToTree(fileContent);
      onLoadConversation(importedRoot);
      setStatus({ type: 'success', message: 'Conversation imported successfully!' });
      setTimeout(() => setStatus(null), 3000);
    } catch (error) {
      console.error('Error importing conversation:', error);
      setStatus({ type: 'error', message: `Failed to import conversation: ${error instanceof Error ? error.message : String(error)}` });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="toolbar-container">
      <div className="toolbar-button-container">
        <button
          onClick={() => setShowPromptSelector(true)}
          disabled={isLoading || !isRootSelected}
          className="toolbar-button toolbar-button--change-prompt"
        >
          Change Task
        </button>

        <button
          onClick={() => setShowToolSelector(true)}
          disabled={isLoading}
          className="toolbar-button toolbar-button--configure-tools"
        >
          Configure Tools ({activeTools.length})
        </button>

        <button
          onClick={() => setShowSaveDialog(true)}
          disabled={isLoading}
          className="toolbar-button toolbar-button--save"
        >
          Save Conversation
        </button>

        <button
          onClick={() => setShowLoadDialog(true)}
          disabled={isLoading}
          className="toolbar-button toolbar-button--load"
        >
          Load Conversation
        </button>

        <button
          onClick={handleExportJSONL}
          disabled={isLoading}
          className="toolbar-button toolbar-button--export-jsonl"
        >
          Export JSONL
        </button>

        <button
          onClick={handleImportJSONL}
          disabled={isLoading}
          className="toolbar-button toolbar-button--import-jsonl"
        >
          Import JSONL
        </button>
      </div>

      {status && (
        <div
          className={`status-message ${status.type === 'error' ? 'status-message--error' : ''}`}
        >
          {status.message}
        </div>
      )}

      {showSaveDialog && (
        <SaveDialog onSave={handleSave} onCancel={() => setShowSaveDialog(false)} />
      )}

      {showLoadDialog && (
        <LoadDialog onLoad={handleLoad} onCancel={() => setShowLoadDialog(false)} />
      )}

      {showPromptSelector && (
        <PromptSelector
          onSelectPrompt={handleSelectPrompt}
          isOpen={showPromptSelector}
          onClose={() => setShowPromptSelector(false)}
        />
      )}

      {showToolSelector && (
        <ToolSelector
          activeTools={activeTools} // Ensure this is correctly passed
          onToolSelectionChange={handleToolSelectionChange}
          isOpen={showToolSelector}
          onClose={() => setShowToolSelector(false)}
          selectedPrompt={selectedPrompt}
        />
      )}
    </div>
  );
};

export default Toolbar;