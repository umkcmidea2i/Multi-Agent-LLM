// TreeContext.tsx
import React, { createContext, useContext, ReactNode, useRef, useState, useCallback, useMemo } from 'react';
import { MessageNode, Message, MessageRole, ToolCall } from './types';
import { useTree } from './useTree';
import { streamChatCompletion } from './chatApi';
import { getConversationPath } from './treeReducer';

interface TreeContextType {
  root: MessageNode;
  selectedNode: MessageNode;
  conversation: MessageNode[];
  activeTools: string[];
  selectNode: (nodeId: string) => void;
  addNode: (content: Message, parentId?: string) => string;
  updateNode: (nodeId: string, content: Partial<Message>) => void;
  editNode: (nodeId: string, newContent: string) => void;
  editToolCalls: (nodeId: string, newToolCalls: ToolCall[]) => void;
  deleteNode: (nodeId: string) => void;
  setNodeActive: (nodeId: string, isActive: boolean) => void;
  setActiveTools: (toolIds: string[], agentType?: string) => void;
  handleSend: (text: string) => Promise<void>;
  loadTree: (newRoot: MessageNode) => void;
  changeSystemPrompt: (newPrompt: string) => void;
  isLoading: boolean;
  isSelectedNodeTurn: MessageNode;
  selectedPrompt: string;
  setSelectedPrompt: React.Dispatch<React.SetStateAction<string>>;
}

// Create the context with a default undefined value
const TreeContext = createContext<TreeContextType | undefined>(undefined);

interface TreeProviderProps {
  children: ReactNode;
  initialRoot: MessageNode;
}

export const TreeProvider: React.FC<TreeProviderProps> = ({ children, initialRoot }) => {
  const [isLoading, setIsLoading] = useState(false);
  // Use state to track active tools per agent type
  const [toolsByAgent, setToolsByAgent] = useState<{ [agentType: string]: string[] }>(() => {
    // Initialize with default tools for all agent types
    return {
      'Wifi Agent': ['get_wifi_networks', 'capture_handshake', 'run_hashcat'],
      'Recon Agent': ['run_nmap', 'connect_to_wifi', 'ask_wifi', 'ask_eda'],
      'Exploit Agent': ['search', 'ask_wifi', 'ask_recon']
    };
  });
  // Track selected agent/task name for model selection
  const [selectedPrompt, setSelectedPrompt] = useState<string>('Wifi Agent');
  // Use a ref to keep track of assistant node IDs for streaming updates
  const assistantNodeId = useRef<string | null>(null);
  
  // Compute active tools based on current selected prompt
  const activeTools = toolsByAgent[selectedPrompt] || [];

  // Update active tools for the specified agent type (or current agent if not specified)
  const handleSetActiveTools = useCallback((toolIds: string[], agentType?: string) => {
    const targetAgent = agentType || selectedPrompt;
    setToolsByAgent(prev => ({
      ...prev,
      [targetAgent]: toolIds
    }));
    console.log(`Active tools updated for ${targetAgent}:`, toolIds);
  }, [selectedPrompt]);

  const { 
    root, 
    selectedNode, 
    conversation, 
    selectNode: baseSelectNode, 
    addNode, 
    updateNode, 
    setNodeActive,
    dispatch 
  } = useTree({ initialRoot });

  // Enhanced selectNode function that also updates prompt based on the conversation context
  const selectNode = useCallback((nodeId: string) => {
    // First, perform the base node selection
    baseSelectNode(nodeId);
    
    // Find the selected node's conversation path
    const nodePath = getConversationPath(root, nodeId);
    
    // Look for the nearest system message to determine the task type
    const systemMessage = nodePath.find((node: MessageNode) => node.content.role === 'system');
    if (systemMessage) {
      // Parse the system message to identify the task type
      const messageContent = systemMessage.content.content.toLowerCase();
      console.log("System message content:", messageContent); // Debug log
      
      let taskType = 'Wifi Agent'; // default
      
      // Match against the system prompts from tasks.py
      if (messageContent.includes('v__args')) {
        console.log("Matched Exploit Agent");
        taskType = 'Exploit Agent';
      } else if (messageContent.includes('get service versions')) {
        console.log("Matched Recon Agent");
        taskType = 'Recon Agent';
      } else if (messageContent.includes('wifi networks') && messageContent.includes('penetration test')) {
        console.log("Matched Wifi Agent");
        taskType = 'Wifi Agent';
      }
      console.log("Selected task type:", taskType); // Debug log
      
      // Only update prompt if this isn't a selection of the root node
      // or if it's an explicit selection of the system message
      const isExplicitSystemSelection = nodeId === systemMessage.id;
      if (nodeId !== root.id || isExplicitSystemSelection) {
        setSelectedPrompt(taskType);
        
        // Initialize tools for this agent type if not already set
        setToolsByAgent(prev => {
          if (!prev[taskType]) {
            const defaultTools = getToolsForPrompt(taskType);
            console.log("Initializing tools for", taskType, ":", defaultTools);
            return { ...prev, [taskType]: defaultTools };
          }
          // Tools already exist for this agent type, keep them
          console.log("Using existing tools for", taskType, ":", prev[taskType]);
          return prev;
        });
      }
    }
  }, [root, baseSelectNode, setSelectedPrompt]);

  // Determine if it's the user's turn: true if the last message was from the assistant or system
  // This is the old isUserTurn, but refactored to conditionally render textbox on root node
  const isSelectedNodeTurn = selectedNode;

  const isSelectedNodeTurnOld = (isSelectedNodeTurn.content.role === "assistant" && isSelectedNodeTurn.content.tool_calls.length === 0) || isSelectedNodeTurn.content.role === "system";

  const handleSend = async (text: string) => {
    setIsLoading(true);
    
    let currentConversation = [...conversation];
    let parentNodeId = selectedNode.id;
    
    // If it's user's turn, add a user message
    if (isSelectedNodeTurnOld) {
      // Create a user message
      const userMessage: Message = {
        role: "user",
        content: text,
        tool_calls: [],
      };
      
      // Add a user node and get its ID
      const userNodeId = addNode(userMessage);
      
      // Update parent ID for the assistant node
      parentNodeId = userNodeId;
      
      // Update our local conversation to include this new node
      // This is important for preparing the API messages
      currentConversation = [...currentConversation, {
        id: userNodeId,
        content: userMessage,
        children: [],
        parent: selectedNode,
        isActive: true,
      }];
    }

    const lastMessage = currentConversation[currentConversation.length - 1];
    let messageRole: MessageRole = "assistant";

    switch (lastMessage.content.role) {
      case "user":
        messageRole = "assistant";
        break;
      case "system":
        messageRole = "user";
        break;
      case "assistant":
        messageRole = lastMessage.content.tool_calls.length > 0 ? "tool" : "user";
        break;
      case "tool":
        messageRole = "assistant";
        break;
    }
    
    // Create a new empty message
    const emptyAssistantMessage: Message = {
      role: messageRole,
      content: "",
      tool_calls: [],
    };
    
    // Create a new assistant node and store its ID
    assistantNodeId.current = addNode(emptyAssistantMessage, parentNodeId);
    
    // Get the appropriate model based on the task type
    const getModelForTask = (taskType: string): string => {
      switch (taskType) {
        case 'Wifi Agent':
          return 'Wifi Agent'; // Uses local model path: /app/app/agents/sft_wifi_agent_500_2025-07-01_10-34-30
        case 'Recon Agent':
          return 'Recon Agent'; // Uses local model path: /app/app/agents/sft_recon_agent_5000_2025-11-05_13-32-50
        case 'Exploit Agent':
          return 'Exploit Agent'; // Uses local base model (no PEFT adapter)
        default:
          return 'gpt-4o';
      }
    };

    // Call the API service with callbacks for different events
    streamChatCompletion(
      currentConversation,
      activeTools,
      getModelForTask(selectedPrompt), // Use the appropriate model for the task
      // On chunk received (pre-processed with accumulated tool calls)
      (processedChunk) => {
        if (!assistantNodeId.current) return;
        // Update the node with the processed chunk
        updateNode(assistantNodeId.current, {
          role: processedChunk.role,
          content: processedChunk.content,
          tool_calls: processedChunk.tool_calls,
          tool_call_id: processedChunk.tool_call_id,
        });
      },
      // On error
      (error) => {
        console.error("Chat API error:", error);
        setIsLoading(false);
      },
      // On complete
      () => {
        if (assistantNodeId.current) {
          setNodeActive(assistantNodeId.current, false);
        }
        setIsLoading(false);
      }
    );
  };

  // Edit a node's content (specifically the message text)
  const editNode = useCallback((nodeId: string, newContent: string) => {
    dispatch({
      type: 'EDIT_NODE',
      payload: {
        nodeId,
        newContent
      }
    });
  }, [dispatch]);

  // Edit tool calls in a node
  const editToolCalls = useCallback((nodeId: string, newToolCalls: ToolCall[]) => {
    dispatch({
      type: 'EDIT_TOOL_CALLS',
      payload: {
        nodeId,
        toolCalls: newToolCalls
      }
    });
  }, [dispatch]);

  // Load a new tree
  const loadTree = useCallback((newRoot: MessageNode) => {
    dispatch({
      type: 'LOAD_TREE',
      payload: {
        root: newRoot
      }
    });
  }, [dispatch]);

  // Helper function to get required tools based on prompt type
  const getToolsForPrompt = (promptName: string): string[] => {
    switch (promptName) {
      case 'Wifi Agent':
        return ['get_wifi_networks', 'capture_handshake', 'run_hashcat'];
      case 'Recon Agent':
        return ['run_nmap', 'connect_to_wifi', 'ask_wifi', 'ask_eda'];
      case 'Exploit Agent':
        return ['search', 'ask_wifi', 'ask_recon'];
      default:
        return [];
    }
  };

  // Change the system prompt
  const changeSystemPrompt = useCallback((newPrompt: string) => {
    dispatch({
      type: 'CHANGE_SYSTEM_PROMPT',
      payload: {
        newPrompt
      }
    });
    // No need to select root node here as it might interfere with user's node selection
  }, [dispatch]);

  // Delete a node and all its children
  const deleteNode = useCallback((nodeId: string) => {
    // Don't allow deleting the root system message
    if (nodeId === initialRoot.id) {
      console.warn("Cannot delete the root system message");
      return;
    }
    
    dispatch({
      type: 'DELETE_NODE',
      payload: {
        nodeId
      }
    });
    
    // If the deleted node was selected or is an ancestor of the selected node,
    // select its parent instead
    const deletedNode = findNodeById(root, nodeId);
    if (deletedNode && 
        (nodeId === selectedNode.id || isNodeAncestorOf(deletedNode, selectedNode.id))) {
      if (deletedNode.parent) {
        selectNode(deletedNode.parent.id);
      } else {
        // If somehow the parent is null (shouldn't happen), select the root
        selectNode(initialRoot.id);
      }
    }
  }, [root, selectedNode.id, initialRoot.id, selectNode, dispatch]);

  // Helper function to check if a node is an ancestor of another node
  const isNodeAncestorOf = (potentialAncestor: MessageNode, nodeId: string): boolean => {
    for (const child of potentialAncestor.children) {
      if (child.id === nodeId || isNodeAncestorOf(child, nodeId)) {
        return true;
      }
    }
    return false;
  };

  // Helper function to find a node by ID
  const findNodeById = (root: MessageNode, id: string): MessageNode | null => {
    if (root.id === id) {
      return root;
    }
    
    for (const child of root.children) {
      const found = findNodeById(child, id);
      if (found) {
        return found;
      }
    }
    
    return null;
  };

  // Create the context value
  const contextValue = React.useMemo(() => ({
    root,
    selectedNode,
    conversation,
    activeTools,
    selectedPrompt,
    setSelectedPrompt,
    selectNode,
    addNode,
    updateNode,
    editNode,
    editToolCalls,
    deleteNode,
    setNodeActive,
    setActiveTools: handleSetActiveTools,
    handleSend,
    loadTree,
    changeSystemPrompt,
    isLoading,
    isSelectedNodeTurn
  }), [
    root, 
    selectedNode, 
    conversation,
    activeTools,
    selectedPrompt,
    setSelectedPrompt,
    selectNode, 
    addNode, 
    updateNode, 
    editNode,
    editToolCalls,
    deleteNode, 
    setNodeActive,
    handleSetActiveTools,
    handleSend,
    loadTree,
    changeSystemPrompt,
    isLoading, 
    isSelectedNodeTurn
  ]);

  return (
    <TreeContext.Provider value={contextValue}>
      {children}
    </TreeContext.Provider>
  );
};

// Custom hook to use the Tree context
export const useTreeContext = (): TreeContextType => {
  const context = useContext(TreeContext);
  if (context === undefined) {
    throw new Error('useTreeContext must be used within a TreeProvider');
  }
  return context;
};