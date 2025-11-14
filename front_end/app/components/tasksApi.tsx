export async function taskPostRequest(url: string, data: any): Promise<any> {
    try {
      console.log('attempting POST request to', url);
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(data)
      });
  
      if (!response.ok) {
        // If the response is not successful, throw an error with the status.
        throw new Error(`HTTP error! status: ${response.status}`);
      }
  
      // Parse and return the JSON response.
      return await response.json();
    } catch (error) {
      console.error('Error making POST request:', error);
      // Re-throw the error for further handling if needed.
      throw error;
    }
  }
  