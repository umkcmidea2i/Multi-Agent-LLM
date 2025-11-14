// toolsApi.ts
import { API_ENDPOINTS } from './constants';

export interface ToolParameter {
  name: string;
  type: string;
  description: string;
  required: boolean;
  enum?: any[];
}

export interface Tool {
  id: string;
  name: string;
  description: string;
  icon?: string;
  category: string;
  parameters: ToolParameter[];
  enabled_by_default: boolean;
}

/**
 * Fetch all available tools from the API
 */
export const fetchAvailableTools = async (): Promise<Tool[]> => {
  try {
    const response = await fetch(`${API_ENDPOINTS.TOOLS}`);
    
    if (!response.ok) {
      throw new Error(`Failed to fetch tools: ${response.statusText}`);
    }
    
    return await response.json();
  } catch (error) {
    console.error('Error fetching tools:', error);
    throw error;
  }
};

/**
 * Fetch a specific tool by ID
 */
export const fetchToolById = async (toolId: string): Promise<Tool> => {
  try {
    const response = await fetch(`${API_ENDPOINTS.TOOLS}/${toolId}`);
    
    if (!response.ok) {
      throw new Error(`Failed to fetch tool: ${response.statusText}`);
    }
    
    return await response.json();
  } catch (error) {
    console.error(`Error fetching tool with ID ${toolId}:`, error);
    throw error;
  }
};