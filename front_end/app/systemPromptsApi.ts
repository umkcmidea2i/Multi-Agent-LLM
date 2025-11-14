// systemPromptsApi.ts
import { API_ENDPOINTS } from './constants';
import { TaskTemplate } from './constants';

/**
 * Fetch all available system prompt templates from the API
 */
export const fetchTasks = async (): Promise<TaskTemplate[]> => {
  try {
    const response = await fetch(API_ENDPOINTS.TASKS);
    
    if (!response.ok) {
      throw new Error(`Failed to fetch system prompts: ${response.statusText}`);
    }
    
    return await response.json();
  } catch (error) {
    console.error('Error fetching system prompts:', error);
    throw error;
  }
};

/**
 * Fetch a specific system prompt template by ID
 */
export const fetchTaskById = async (taskId: string): Promise<TaskTemplate> => {
  try {
    const response = await fetch(`${API_ENDPOINTS.TASKS}/${taskId}`);
    
    if (!response.ok) {
      throw new Error(`Failed to fetch system prompt: ${response.statusText}`);
    }
    
    return await response.json();
  } catch (error) {
    console.error(`Error fetching system prompt with ID ${taskId}:`, error);
    throw error;
  }
};

/**
 * Format a system prompt template with variable values
 */
export const formatTasks = (
  template: TaskTemplate, 
  variables: Record<string, string>
): string => {
  let formatted = template.system_prompt;
  // Replace each variable placeholder with its value
  Object.entries(variables).forEach(([name, value]) => {
    formatted = formatted.replace(new RegExp(`{${name}}`, 'g'), value);
  });
  
  return formatted;
};

/**
 * Get variables with default values from a template
 */
export const getDefaultVariables = (template: TaskTemplate): Record<string, string> => {
  const variables: Record<string, string> = {};
  
  template.variables.forEach(variable => {
    variables[variable.name] = variable.defaultValue;
  });
  
  return variables;
};