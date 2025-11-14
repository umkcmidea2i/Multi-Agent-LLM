// localStorageApi.ts
import { MessageNode } from './types';
import { treeToJSONL, jsonlToTree } from './conversationApi';

/**
 * Saves the conversation tree as a downloadable JSONL file
 */
export const downloadConversation = (root: MessageNode, title: string): void => {
  // Convert the tree to JSONL format
  const jsonlData = treeToJSONL(root);
  
  // Create a Blob with the JSONL data
  const blob = new Blob([jsonlData], { type: 'application/jsonl' });
  
  // Create a URL for the Blob
  const url = URL.createObjectURL(blob);
  
  // Create a temporary link element to trigger the download
  const link = document.createElement('a');
  link.href = url;
  link.download = `${title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.jsonl`;
  
  // Trigger the download
  document.body.appendChild(link);
  link.click();
  
  // Clean up
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

/**
 * Loads a conversation tree from a JSONL file
 * Returns a Promise that resolves to the root MessageNode
 */
export const uploadConversation = (): Promise<MessageNode> => {
  return new Promise((resolve, reject) => {
    // Create a file input element
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.jsonl,application/jsonl';
    
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) {
        reject(new Error('No file selected'));
        return;
      }
      
      const reader = new FileReader();
      
      reader.onload = (event) => {
        try {
          const jsonlData = event.target?.result as string;
          const root = jsonlToTree(jsonlData);
          resolve(root);
        } catch (error) {
          reject(new Error('Failed to parse the file. It may not be a valid conversation JSONL file.'));
        }
      };
      
      reader.onerror = () => {
        reject(new Error('Failed to read the file'));
      };
      
      // Read the file as text
      reader.readAsText(file);
    };
    
    // Trigger the file selection dialog
    input.click();
  });
};

/**
 * Save conversations to localStorage
 */
export const saveToLocalStorage = (root: MessageNode, title: string): string => {
  // Generate a unique ID
  const id = `conv_${Date.now()}`;
  
  // Convert the tree to JSONL format
  const jsonlData = treeToJSONL(root);
  
  // Create the conversation record
  const record = {
    id,
    title,
    createdAt: new Date().toISOString(),
    data: jsonlData
  };
  
  // Get existing conversations from localStorage
  const storedConversations = localStorage.getItem('conversations');
  let conversations = storedConversations ? JSON.parse(storedConversations) : [];
  
  // Add the new conversation
  conversations.push(record);
  
  // Save back to localStorage
  localStorage.setItem('conversations', JSON.stringify(conversations));
  
  return id;
};

/**
 * Get a list of conversations from localStorage
 */
export const getLocalStorageConversations = (): { id: string, title: string, createdAt: string }[] => {
  const storedConversations = localStorage.getItem('conversations');
  if (!storedConversations) {
    return [];
  }
  
  try {
    const conversations = JSON.parse(storedConversations);
    return conversations.map((conv: any) => ({
      id: conv.id,
      title: conv.title,
      createdAt: conv.createdAt
    }));
  } catch (error) {
    console.error('Error parsing conversations from localStorage:', error);
    return [];
  }
};

/**
 * Load a conversation from localStorage
 */
export const loadFromLocalStorage = (id: string): MessageNode | null => {
  const storedConversations = localStorage.getItem('conversations');
  if (!storedConversations) {
    return null;
  }
  
  try {
    const conversations = JSON.parse(storedConversations);
    const conversation = conversations.find((conv: any) => conv.id === id);
    
    if (!conversation) {
      return null;
    }
    
    return jsonlToTree(conversation.data);
  } catch (error) {
    console.error('Error loading conversation from localStorage:', error);
    return null;
  }
};

/**
 * Delete a conversation from localStorage
 */
export const deleteFromLocalStorage = (id: string): boolean => {
  const storedConversations = localStorage.getItem('conversations');
  if (!storedConversations) {
    return false;
  }
  
  try {
    let conversations = JSON.parse(storedConversations);
    const initialLength = conversations.length;
    
    conversations = conversations.filter((conv: any) => conv.id !== id);
    
    if (conversations.length === initialLength) {
      return false; // Nothing was deleted
    }
    
    localStorage.setItem('conversations', JSON.stringify(conversations));
    return true;
  } catch (error) {
    console.error('Error deleting conversation from localStorage:', error);
    return false;
  }
};