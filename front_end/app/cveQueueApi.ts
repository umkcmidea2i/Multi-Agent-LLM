// cveQueueApi.ts
// API functions for CVE queue management

export interface QueueStatus {
  exists: boolean;
  queue_size: number;
  total_added: number;
  total_processed: number;
  remaining: number;
  queue_id?: string;
  created_at?: string;
}

// Wifi controller service base URL (default port 8000)
// In production, this should match the wifi_service config from the API
const WIFI_CONTROLLER_BASE_URL = 'http://localhost:8000';

/**
 * Fetch CVE queue status
 * 
 * @returns Queue status including remaining count
 */
export const fetchQueueStatus = async (): Promise<QueueStatus> => {
  try {
    const url = `${WIFI_CONTROLLER_BASE_URL}/queue_status`;
    const response = await fetch(url);
    
    if (!response.ok) {
      throw new Error(`Failed to fetch queue status: ${response.statusText}`);
    }
    
    return await response.json();
  } catch (error) {
    console.error('Error fetching queue status:', error);
    throw error;
  }
};

