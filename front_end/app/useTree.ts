// useTree.ts
import { useReducer, useCallback, useRef, useEffect } from 'react';
import { MessageNode, Message } from './types';
import { treeReducer, getConversationPath, TreeAction } from './treeReducer';
import { v4 as uuidv4 } from 'uuid';

interface UseTreeOptions {
  initialRoot: MessageNode;
}

// Define the return type with dispatch included
interface UseTreeResult {
  root: MessageNode;
  selectedNode: MessageNode;
  conversation: MessageNode[];
  selectNode: (nodeId: string) => void;
  addNode: (content: Message, parentId?: string) => string;
  updateNode: (nodeId: string, content: Partial<Message>) => void;
  setNodeActive: (nodeId: string, isActive: boolean) => void;
  dispatch: React.Dispatch<TreeAction>;
}

export const useTree = ({ initialRoot }: UseTreeOptions): UseTreeResult => {
  const initialState = {
    root: initialRoot,
    selectedNodeId: initialRoot.id,
  };

  const [state, dispatch] = useReducer(treeReducer, initialState);
  const pendingNodeId = useRef<string | null>(null);
  
  // Get current conversation path - recalculate whenever root or selectedNodeId changes
  const conversation = getConversationPath(state.root, state.selectedNodeId);
  
  // For debugging
  useEffect(() => {
    console.log("Root or selectedNodeId changed, recalculating conversation path");
  }, [state.root, state.selectedNodeId]);
  
  // Get the currently selected node
  const selectedNode = conversation[conversation.length - 1];

  // Select a node
  const selectNode = useCallback((nodeId: string) => {
    dispatch({
      type: 'SELECT_NODE',
      payload: { nodeId }
    });
  }, []);

  // Add a new node as a child of the specified parent
  const addNode = useCallback((content: Message, parentId: string = selectedNode.id) => {
    // Generate a random ID for the new node
    const newNodeId = uuidv4();
    
    // Store the ID in a ref so we can return it
    pendingNodeId.current = newNodeId;
    
    dispatch({
      type: 'ADD_NODE',
      payload: {
        parentId,
        content,
        nodeId: newNodeId // Pass the pre-generated ID to the reducer
      }
    });
    
    // Return the ID of the newly created node
    return pendingNodeId.current;
  }, [selectedNode.id]);

  // Update a node's content
  const updateNode = useCallback((nodeId: string, content: Partial<Message>) => {
    dispatch({
      type: 'UPDATE_NODE',
      payload: {
        nodeId,
        content
      }
    });
  }, []);

  // Set a node's active state
  const setNodeActive = useCallback((nodeId: string, isActive: boolean) => {
    dispatch({
      type: 'SET_NODE_ACTIVE',
      payload: {
        nodeId,
        isActive
      }
    });
  }, []);

  return {
    root: state.root,
    selectedNode,
    conversation,
    selectNode,
    addNode,
    updateNode,
    setNodeActive,
    dispatch  // Expose the dispatch function
  };
};