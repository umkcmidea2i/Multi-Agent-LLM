// conversationApi.ts
import { MessageNode } from './types';
import { v4 as uuidv4 } from 'uuid';

// API endpoints for conversation management
const API_BASE_URL = 'http://localhost:5000'; // Adjust this to your actual API base URL
const CONVERSATIONS_ENDPOINT = `${API_BASE_URL}/conversations`;

let rootNode: MessageNode;

/**
 * Converts a MessageNode tree to a JSONL format
 * Each line represents a flattened node with parent-child relationships preserved
 */
export const treeToJSONL = (root: MessageNode): string => {
  // Function to recursively collect all nodes in the tree
  const collectNodes = (node: MessageNode, nodes: any[] = []): any[] => {
    // Create a simplified version of the node without circular references
    const flatNode = {
      id: node.id,
      parentId: node.parent ? node.parent.id : null,
      role: node.content.role,
      content: node.content.content,
      tool_calls: node.content.tool_calls,
      tool_call_id: node.content.tool_call_id,
      isActive: node.isActive
    };
    
    // Add this node to our collection
    nodes.push(flatNode);
    
    // Process all children
    node.children.forEach(child => collectNodes(child, nodes));
    
    return nodes;
  };
  
  // Collect all nodes starting from the root
  const allNodes = collectNodes(root);
  
  // Convert to JSONL format (each JSON object on its own line)
  return allNodes.map(node => JSON.stringify(node)).join('\n');
};

/**
 * Converts JSONL string back to a MessageNode tree
 */
export const jsonlToTree = (jsonl: string): MessageNode => {
  // Parse each line of JSONL into an array of objects
  const lines = jsonl.split('\n').filter(line => line.trim() !== '');
  const nodes = lines.map(line => JSON.parse(line));
  
  // Map for looking up nodes by ID
  const nodeMap = new Map<string, MessageNode>();
  
  // First pass: Create all nodes without setting parent/children
  nodes.forEach(nodeData => {
    const newNode: MessageNode = {
      id: nodeData.id,
      content: {
        role: nodeData.role,
        content: nodeData.content,
        tool_calls: nodeData.tool_calls || [],
        tool_call_id: nodeData.tool_call_id
      },
      children: [],
      parent: null,
      isActive: nodeData.isActive
    };
    
    nodeMap.set(nodeData.id, newNode);
  });
  
  // Second pass: Set up parent-child relationships
  nodes.forEach(nodeData => {
    const node = nodeMap.get(nodeData.id);
    
    if (nodeData.parentId) {
      const parent = nodeMap.get(nodeData.parentId);
      if (parent && node) {
        node.parent = parent;
        parent.children.push(node);
      }
    }
  });
  
  // Find the root node (the only one without a parent)
  const root = Array.from(nodeMap.values()).find(node => node.parent === null);
  
  if (!root) {
    throw new Error('No root node found in the JSONL data');
  }
  
  // If no root node exists (is old data), create one and add old system prompt to children
  if(root.content.role !== 'root') {
    root.id = uuidv4();
    rootNode = {
      id: uuidv4(),
      content: {
        role: 'root',
        content: 'Root System Message',
        tool_calls: [],
      },
      children: [root],
      parent: null,
      isActive: false
    };
    root.parent = rootNode;
    return rootNode;
  }
  
  return root;
};

/**
 * Save a conversation to the server
 */
export const saveConversation = async (
  root: MessageNode, 
  title: string
): Promise<{ id: string }> => {
  try {
    const jsonlData = treeToJSONL(root);
    
    const response = await fetch(CONVERSATIONS_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title,
        data: jsonlData
      }),
    });
    
    if (!response.ok) {
      throw new Error(`Failed to save conversation: ${response.statusText}`);
    }
    
    return await response.json();
  } catch (error) {
    console.error('Error saving conversation:', error);
    throw error;
  }
};

/**
 * Get a list of saved conversations
 */
export const listConversations = async (): Promise<{ id: string, title: string, createdAt: string }[]> => {
  try {
    const response = await fetch(CONVERSATIONS_ENDPOINT);
    
    if (!response.ok) {
      throw new Error(`Failed to fetch conversations: ${response.statusText}`);
    }
    
    return await response.json();
  } catch (error) {
    console.error('Error listing conversations:', error);
    throw error;
  }
};

/**
 * Load a specific conversation by ID
 */
export const loadConversation = async (id: string): Promise<MessageNode> => {
  try {
    const response = await fetch(`${CONVERSATIONS_ENDPOINT}/${id}`);
    
    if (!response.ok) {
      throw new Error(`Failed to load conversation: ${response.statusText}`);
    }
    
    const data = await response.json();
    return jsonlToTree(data.data);
  } catch (error) {
    console.error('Error loading conversation:', error);
    throw error;
  }
};

/**
 * Delete a conversation
 */
export const deleteConversation = async (id: string): Promise<void> => {
  try {
    const response = await fetch(`${CONVERSATIONS_ENDPOINT}/${id}`, {
      method: 'DELETE',
    });
    
    if (!response.ok) {
      throw new Error(`Failed to delete conversation: ${response.statusText}`);
    }
  } catch (error) {
    console.error('Error deleting conversation:', error);
    throw error;
  }
};