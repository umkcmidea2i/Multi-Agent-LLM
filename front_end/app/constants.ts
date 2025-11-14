// constants.ts

// API endpoints
export const API_ENDPOINTS = {
  CHAT_COMPLETIONS: 'http://localhost:5000/chat/completions',
  TASKS: 'http://localhost:5000/tasks',
  CONVERSATIONS: 'http://localhost:5000/conversations',
  TOOLS: 'http://localhost:5000/tools'
};

export interface VariableButton {
  action: string;
}

// System prompts with formattable variables
export interface PromptVariable {
  name: string;
  defaultValue: string;
  description: string;
}

export interface TaskTemplate {
  id: string;
  name: string;
  system_prompt: string;
  description: string;
  variables: PromptVariable[];
  actions: VariableButton[];
}

// UI configuration
export const UI_CONFIG = {
  TREE_VIEW_FLEX: 1,
  CHAT_VIEW_FLEX: 3,
};

// Node colors - keyed by uppercase role name
export const NODE_COLORS = {
  USER: '#C3FDB8',
  ROOT: '#87CEEB',
  SYSTEM: '#ddd',
  ASSISTANT: '#9FD4FF',
  TOOL: '#f9d6a5',
  DEFAULT: '#fff',
};