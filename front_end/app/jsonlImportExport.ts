// jsonlImportExport.ts
import { v4 as uuidv4 } from 'uuid';
import { MessageNode, Message, ToolCall, MessageRole } from './types';

/**
 * Normalizes role strings to valid MessageRole values
 */
const normalizeRole = (role: string): MessageRole => {
  role = role.toLowerCase();
  
  if (role === 'user' || role === 'human') {
    return 'user';
  } else if (role === 'assistant' || role === 'ai') {
    return 'assistant';
  } else if (role === 'system') {
    return 'system';
  } else if (role === 'tool' || role === 'function') {
    return 'tool';
  } else if (role === 'root') {
    return 'root';
  }
  
  console.warn(`Unknown role encountered during import: "${role}". Defaulting to "assistant".`);
  return 'assistant';
};

export const importJSONLToTree = (jsonlContent: string): MessageNode => {
  const lines = jsonlContent.split('\n').filter(line => line.trim() !== '');
  const conversations = lines.map(line => {
    try {
      return JSON.parse(line);
    } catch (error) {
      console.error('Error parsing JSON line:', line, error);
      return null;
    }
  }).filter(Boolean);

  if (conversations.length === 0) {
    throw new Error('No valid conversations found in JSONL file');
  }

  const firstConversation = conversations[0];
  const hasExistingRootNode = firstConversation.messages.length > 0 &&  firstConversation.messages[0].role === 'root';

  let rootNode: MessageNode;
  let startIndex = 0;

  if (hasExistingRootNode) {
    startIndex = 1;
  }

  rootNode = {
    id: uuidv4(),
    content: {
      role: 'root',
      content: 'Root System Message',
      tool_calls: [],
    },
    children: [],
    parent: null,
    isActive: false
  };

  // Map to track nodes by their parent-specific path signature
  const nodeMap = new Map<string, MessageNode>();
  nodeMap.set('root', rootNode);

  // Process each conversation (each is a path from root to leaf)
  for (const conversation of conversations) {
    if (!conversation.messages || !Array.isArray(conversation.messages)) {
      console.warn('Conversation without messages array, skipping');
      continue;
    }

    let currentNode = rootNode;
    let lastSystemNode: MessageNode | null = null;

    for (let i = startIndex; i < conversation.messages.length; i++) {
      const messageData = conversation.messages[i];

      // Create a signature including the parent's ID
      const createPathSignature = (msg: any, parentId: string) => {
        const createToolCallSignature = (toolCall: any) => {
          return [
            toolCall.id || 'noId',
            toolCall.type || 'noType',
            toolCall.function?.name || 'noName',
            JSON.stringify(toolCall.function?.arguments || {}),
            hashCode(JSON.stringify(toolCall))
          ].join('_');
        };

        const toolCallSignatures = msg.tool_calls 
          ? msg.tool_calls.map(createToolCallSignature).join('|')
          : '';
        
        return [
          parentId,  // Unique identifier for branch separation
          msg.role,
          msg.content?.substring(0, 1000) || '',
          toolCallSignatures
        ].join('|');
      };

      const hashCode = (str: string): number => {
        let hash = 0;
        for (let i = 0; i < str.length; i++) {
          const char = str.charCodeAt(i);
          hash = ((hash << 5) - hash) + char;
          hash = hash & hash;
        }
        return Math.abs(hash);
      };

      // Include the parent's ID in the path signature
      const pathSignature = createPathSignature(messageData, currentNode.id);

      if (nodeMap.has(pathSignature)) {
        currentNode = nodeMap.get(pathSignature)!;
        if (messageData.role === 'system') {
          lastSystemNode = currentNode;
        }
        continue;
      }

      if (messageData.role === 'system') {
        const systemNode: MessageNode = {
          id: uuidv4(),
          content: {
            role: 'system',
            content: messageData.content || 'System Message',
            tool_calls: messageData.tool_calls || []
          },
          children: [],
          parent: currentNode,
          isActive: false
        };

        currentNode.children.push(systemNode);
        currentNode = systemNode;
        lastSystemNode = systemNode;

        nodeMap.set(pathSignature, systemNode);
        continue;
      }

      const newNode: MessageNode = {
        id: uuidv4(),
        content: {
          role: normalizeRole(messageData.role),
          content: messageData.content || '',
          tool_calls: messageData.tool_calls || [],
          tool_call_id: messageData.tool_call_id
        },
        children: [],
        parent: currentNode || lastSystemNode || rootNode,
        isActive: false
      };

      (currentNode || lastSystemNode || rootNode).children.push(newNode);
      currentNode = newNode;

      nodeMap.set(pathSignature, newNode);
    }
  }

  return rootNode;
};


/**
 * Exports a MessageNode tree to JSONL format, where each line is a conversation branch
 * @param root - The root MessageNode of the tree to export
 * @returns JSONL string with each line containing a conversation path
 */
export const exportTreeToJSONL = (root: MessageNode): string => {
  const branches: any[] = [];
  
  // Function to collect all paths from root to leaf
  const collectPaths = (node: MessageNode, currentPath: any[] = []) => {
    // Add current node to path
    const nodeMsg: { role: MessageRole; content: string; tool_calls?: ToolCall[]; tool_call_id?: string } = {
      role: node.content.role,
      content: node.content.content
    };
    
    // Add tool calls if present
    if (node.content.tool_calls && node.content.tool_calls.length > 0) {
      nodeMsg['tool_calls'] = node.content.tool_calls;
    }
    
    // Add tool_call_id if present
    if (node.content.tool_call_id) {
      nodeMsg['tool_call_id'] = node.content.tool_call_id;
    }
    
    const newPath = [...currentPath, nodeMsg];
    
    // If it's a leaf node, add the path to branches
    if (node.children.length === 0) {
      branches.push({ messages: newPath });
      return;
    }
    
    // Otherwise, continue traversing each child
    for (const child of node.children) {
      collectPaths(child, newPath);
    }
  };
  
  // Start collecting paths from the root
  collectPaths(root, []);
  
  // Convert to JSONL format
  return branches.map(branch => JSON.stringify(branch)).join('\n');
};

/**
 * Triggers a file download in the browser
 * @param content - Content to download
 * @param filename - Name of the file
 * @param contentType - MIME type of the content
 */
export const downloadAsFile = (content: string, filename: string, contentType: string = 'application/jsonl'): void => {
  const blob = new Blob([content], { type: contentType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

/**
 * Opens a file selection dialog and reads the selected file
 * @returns Promise that resolves to the file content
 */
export const selectAndReadFile = (accept: string = '.jsonl,application/jsonl'): Promise<string> => {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) {
        reject(new Error('No file selected'));
        return;
      }
      
      const reader = new FileReader();
      
      reader.onload = (event) => {
        try {
          const content = event.target?.result as string;
          resolve(content);
        } catch (error) {
          reject(new Error('Failed to read the file'));
        }
      };
      
      reader.onerror = () => {
        reject(new Error('Failed to read the file'));
      };
      
      reader.readAsText(file);
    };
    
    input.click();
  });
};