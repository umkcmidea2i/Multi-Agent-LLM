// treeReducer.ts
import { MessageNode, Message, ToolCall } from './types';

// Define action types
export type TreeAction = 
  | { type: 'SELECT_NODE'; payload: { nodeId: string } }
  | { type: 'ADD_NODE'; payload: { parentId: string; content: Message; nodeId: string } }
  | { type: 'UPDATE_NODE'; payload: { nodeId: string; content: Partial<Message> } }
  | { type: 'EDIT_NODE'; payload: { nodeId: string; newContent: string } }
  | { type: 'EDIT_TOOL_CALLS'; payload: { nodeId: string; toolCalls: ToolCall[] } }
  | { type: 'DELETE_NODE'; payload: { nodeId: string } }
  | { type: 'SET_NODE_ACTIVE'; payload: { nodeId: string; isActive: boolean } }
  | { type: 'LOAD_TREE'; payload: { root: MessageNode } }
  | { type: 'CHANGE_SYSTEM_PROMPT'; payload: { newPrompt: string } };

// Define the state structure
export interface TreeState {
  root: MessageNode;
  selectedNodeId: string;
}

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

// Helper function to create a deep copy of the tree
const cloneTree = (node: MessageNode, parent: MessageNode | null = null): MessageNode => {
  // Create a new node with copied properties
  const clonedNode: MessageNode = {
    ...node,
    parent: parent, // Set the parent reference
    children: [], // Will populate children next
    content: { ...node.content } // Clone the content object
  };
  
  // Recursively clone children with the new node as their parent
  clonedNode.children = node.children.map(child => 
    cloneTree(child, clonedNode)
  );
  
  return clonedNode;
};

// Helper function to find the root system message
const findSystemMessage = (root: MessageNode): MessageNode | null => {
  // Check if the root is a system message
  if (root.content.role === 'system') {
    return root;
  }

  // If the root is not a system message, look through immediate children
  // as system messages are typically at or near the root
  for (const child of root.children) {
    if (child.content.role === 'system') {
      return child;
    }
  }

  // If still not found, do a more thorough search through the tree
  for (const child of root.children) {
    const systemNode = findSystemNodeInSubtree(child);
    if (systemNode) {
      return systemNode;
    }
  }
  
  // If no system message is found at all, return the root as a fallback
  // This way we always return a node that can be edited
  return root;
};

// Helper to recursively search for a system node
const findSystemNodeInSubtree = (node: MessageNode): MessageNode | null => {
  if (node.content.role === 'system') {
    return node;
  }
  
  for (const child of node.children) {
    const systemNode = findSystemNodeInSubtree(child);
    if (systemNode) {
      return systemNode;
    }
  }
  
  return null;
};

// The reducer function
export const treeReducer = (state: TreeState, action: TreeAction): TreeState => {
  switch (action.type) {
    case 'SELECT_NODE': {
      const { nodeId } = action.payload;
      return {
        ...state,
        selectedNodeId: nodeId,
      };
    }
    
    case 'ADD_NODE': {
      const { parentId, content, nodeId } = action.payload;
      const newRoot = cloneTree(state.root, null);
      const parentNode = findNodeById(newRoot, parentId);
      
      if (!parentNode) {
        console.error(`Parent node with ID ${parentId} not found`);
        return state;
      }
      
      const newNode: MessageNode = {
        id: nodeId, // Use the ID passed from the action
        content,
        children: [],
        parent: parentNode,
        isActive: true,
      };
      
      parentNode.children.push(newNode);
      
      return {
        root: newRoot,
        selectedNodeId: newNode.id,
      };
    }
    
    case 'UPDATE_NODE': {
      const { nodeId, content } = action.payload;
      const newRoot = cloneTree(state.root, null);
      const node = findNodeById(newRoot, nodeId);
      
      if (!node) {
        console.error(`Node with ID ${nodeId} not found`);
        return state;
      }
      
      node.content = {
        ...node.content,
        ...content,
      };
      
      return {
        ...state,
        root: newRoot,
      };
    }
    
    case 'SET_NODE_ACTIVE': {
      const { nodeId, isActive } = action.payload;
      const newRoot = cloneTree(state.root, null);
      const node = findNodeById(newRoot, nodeId);
      
      if (!node) {
        console.error(`Node with ID ${nodeId} not found`);
        return state;
      }
      
      node.isActive = isActive;
      
      return {
        ...state,
        root: newRoot,
      };
    }
    
    case 'EDIT_NODE': {
      const { nodeId, newContent } = action.payload;
      const newRoot = cloneTree(state.root, null);
      const node = findNodeById(newRoot, nodeId);
      
      if (!node) {
        console.error(`Node with ID ${nodeId} not found`);
        return state;
      }
      
      // Update only the content string, not the entire content object
      node.content = {
        ...node.content,
        content: newContent
      };
      
      return {
        ...state,
        root: newRoot,
      };
    }
    
    case 'EDIT_TOOL_CALLS': {
      const { nodeId, toolCalls } = action.payload;
      const newRoot = cloneTree(state.root, null);
      const node = findNodeById(newRoot, nodeId);
      
      if (!node) {
        console.error(`Node with ID ${nodeId} not found`);
        return state;
      }
      
      // Update only the tool_calls array, preserving other content
      node.content = {
        ...node.content,
        tool_calls: toolCalls
      };
      
      return {
        ...state,
        root: newRoot,
      };
    }
    
    case 'DELETE_NODE': {
      const { nodeId } = action.payload;
      const newRoot = cloneTree(state.root, null);
      
      // Don't allow deleting the root node
      if (nodeId === newRoot.id) {
        console.warn("Cannot delete the root node");
        return state;
      }
      
      // Find the parent of the node to delete
      const removeNodeFromParent = (parent: MessageNode, idToRemove: string): boolean => {
        const indexToRemove = parent.children.findIndex(child => child.id === idToRemove);
        
        if (indexToRemove !== -1) {
          // Remove the node from its parent's children array
          parent.children.splice(indexToRemove, 1);
          return true;
        }
        
        // If not found directly, recursively check in children
        for (const child of parent.children) {
          if (removeNodeFromParent(child, idToRemove)) {
            return true;
          }
        }
        
        return false;
      };
      
      // Try to remove the node from the tree
      const removed = removeNodeFromParent(newRoot, nodeId);
      
      if (!removed) {
        console.error(`Failed to remove node with ID ${nodeId}`);
        return state;
      }
      
      // If the selected node was deleted, update the selection to root
      const newSelectedNodeId = 
        state.selectedNodeId === nodeId || 
        !findNodeById(newRoot, state.selectedNodeId) 
          ? newRoot.id 
          : state.selectedNodeId;
      
      console.log("After deletion, new selected node ID:", newSelectedNodeId);
      
      return {
        root: newRoot,
        selectedNodeId: newSelectedNodeId,
      };
    }
    
    case 'LOAD_TREE': {
      const { root } = action.payload;
      
      // Return a new state with the loaded tree
      return {
        root,
        selectedNodeId: root.id, // Select the root node by default
      };
    }
    
    case 'CHANGE_SYSTEM_PROMPT': {
      const { newPrompt } = action.payload;
      const newRoot = cloneTree(state.root, null);
      
      // Update the system prompt in the root node's content
      newRoot.content = {
        ...newRoot.content,
        systemPrompt: newPrompt
      };
      
      return {
        root: newRoot,
        selectedNodeId: state.selectedNodeId,
      };
    }
    
    default:
      return state;
  }
};

// Helper function to get the conversation path from root to selected node
export const getConversationPath = (root: MessageNode, selectedNodeId: string): MessageNode[] => {
  const conversation: MessageNode[] = [];
  
  // Find the selected node
  const selectedNode = findNodeById(root, selectedNodeId);
  if (!selectedNode) {
    console.error(`Selected node with ID ${selectedNodeId} not found`);
    return [root]; // Return just the root if selected node not found
  }
  
  // Build path from selected node up to root
  let current: MessageNode | null = selectedNode;
  while (current) {
    conversation.push(current);
    current = current.parent;
  }
  
  // Reverse to get path from root to selected node
  return conversation.reverse();
};