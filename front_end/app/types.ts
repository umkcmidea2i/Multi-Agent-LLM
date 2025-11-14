// Define the available message roles as a union type
export type MessageRole = 'user' | 'assistant' | 'system' | 'tool' | 'root';

export interface FunctionCall {
  name: string;
  arguments: string | Object;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: FunctionCall;
}

// Base interface for all message types
export interface Message {
  role: MessageRole;
  content: string;
  tool_calls: ToolCall[];
  tool_call_id?: string;
}

// The node structure for our tree
export interface MessageNode {
  id: string;
  content: Message;
  children: MessageNode[];
  parent: MessageNode | null;
  isActive: boolean;
}

// For handling streaming chunks that might have partial data
export interface StreamChunk extends Partial<Message> {
  // Partial because chunks may contain incomplete data
}