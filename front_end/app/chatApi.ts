// chatApi.ts
import { MessageNode, Message, StreamChunk, ToolCall } from './types';
import { API_ENDPOINTS } from './constants';

// Function to convert our app's MessageNode to API format
export const prepareMessagesForAPI = (messages: MessageNode[]): Partial<Message>[] => {
  return messages.map(node => {
    if (node.content.role === "user") {
      return { role: "user", content: node.content.content };
    } else if (node.content.role === "system") {
      return { role: "system", content: node.content.content };
    } else if (node.content.role === "tool") {
      return { 
        role: "tool", 
        content: node.content.content, 
        tool_call_id: node.content.tool_call_id 
      };
    }
    
    if (node.content.role === "assistant" && node.content.tool_calls.length > 0) {
      return { 
        role: "assistant", 
        content: node.content.content, 
        tool_calls: node.content.tool_calls.map(call => ({
          id: call.id,
          type: "function",
          function: {
            name: call.function.name,
            arguments: call.function.arguments,
          },
        }))
      };
    } else {
      return { role: "assistant", content: node.content.content, tool_calls: [] };
    }
  });
};

// Function to handle streaming chat completions with proper tool call accumulation
export const streamChatCompletion = async (
  messages: MessageNode[],
  activeTools: string[],
  model: string,
  onChunk: (processedChunk: Message) => void,
  onError: (error: Error) => void,
  onComplete: () => void
): Promise<void> => {
  try {
    const apiMessages = prepareMessagesForAPI(messages);

    const response = await fetch(API_ENDPOINTS.CHAT_COMPLETIONS, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ 
        messages: apiMessages,
        active_tools: activeTools,
        model: model
      }),
    });

    if (!response.ok) {
      throw new Error(`HTTP error! Status: ${response.status}`);
    }
    
    if (!response.body) {
      throw new TypeError("Response body is null; streaming not supported in this context");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let done = false;

    // Keep track of the state of the response
    let currentContent = "";
    let currentRole = "";
    const toolCallsMap: Record<string, ToolCall> = {};
    let currentToolCallId: string | undefined = undefined;

    // Buffer to hold partial lines across chunks
    let buffer = "";

    while (!done) {
      const { value, done: doneReading } = await reader.read();
      done = doneReading;

      if (value) {
        // Decode with streaming flag to properly handle multi-byte characters
        const decoded = decoder.decode(value, { stream: true });
        buffer += decoded;

        // Process complete lines; keep the last partial line in buffer
        const lines = buffer.split("\n");
        buffer = lines.pop() || ""; // remainder (possibly partial)

        lines
          .map(line => line.trim())
          .filter(line => line.length > 0)
          .forEach((chunkStr) => {
          try {
            // Skip empty chunks
            if (!chunkStr || chunkStr.trim() === '') {
              return;
            }
            
            console.log('Processing chunk:', chunkStr);
            console.log('Chunk length:', chunkStr.length);
            console.log('Chunk type:', typeof chunkStr);
            
            const chunk = JSON.parse(chunkStr) as StreamChunk;
            
            // Validate chunk structure
            if (!chunk || typeof chunk !== 'object') {
              console.warn('Invalid chunk structure:', chunk);
              return;
            }
            
            // Update role if it's provided
            if (chunk.role) {
              currentRole = chunk.role;
            }
            
            // Append content if it's provided
            if (chunk.content !== undefined && chunk.content !== null) {
              // Handle escaped newlines and other characters
              const content = typeof chunk.content === 'string' 
                ? chunk.content.replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\t/g, '\t')
                : String(chunk.content);
              currentContent += content;
            }
            
            // Process tool calls
            if (chunk.tool_calls && Array.isArray(chunk.tool_calls) && chunk.tool_calls.length > 0) {
              chunk.tool_calls.forEach((incomingCall: any) => {
                if (incomingCall && incomingCall.id && incomingCall.function) {
                  if (toolCallsMap[incomingCall.id]) {
                    // If we already have this tool call, update the arguments by appending
                    const existingCall = toolCallsMap[incomingCall.id];
                    
                    const existingArgs = typeof existingCall.function.arguments === 'string'
                      ? existingCall.function.arguments
                      : JSON.stringify(existingCall.function.arguments);
                      
                    const newArgs = typeof incomingCall.function.arguments === 'string'
                      ? incomingCall.function.arguments
                      : JSON.stringify(incomingCall.function.arguments);
                    
                    existingCall.function.arguments = existingArgs + newArgs;
                  } else {
                    // New tool call, add it to our accumulated list
                    toolCallsMap[incomingCall.id] = {
                      id: incomingCall.id,
                      type: incomingCall.type || 'function',
                      function: {
                        name: incomingCall.function.name || 'unknown',
                        arguments: incomingCall.function.arguments || ''
                      }
                    };
                  }
                }
              });
            }
            
            // Update tool call ID if provided
            if (chunk.tool_call_id) {
              currentToolCallId = chunk.tool_call_id;
            }
            
            // Create a processed response
            const processedResponse: Message = {
              role: currentRole as any, // Type assertion since we know it will be set properly
              content: currentContent,
              tool_calls: Object.values(toolCallsMap),
              tool_call_id: currentToolCallId
            };
            
            // Send the processed chunk to the callback
            onChunk(processedResponse);
          } catch (e) {
            console.error("Error parsing chunk:", e, "Chunk content:", chunkStr);
            // Don't break the stream, just log the error and continue
          }
        });
      }
    }
    
    // Flush any remaining buffered data (in case the stream ended without a trailing newline)
    if (buffer.trim().length > 0) {
      try {
        const chunk = JSON.parse(buffer) as StreamChunk;
        const content = typeof chunk.content === 'string' 
          ? chunk.content.replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\t/g, '\t')
          : String(chunk.content ?? '');
        const processedResponse: Message = {
          role: (chunk.role || currentRole) as any,
          content: currentContent + content,
          tool_calls: Object.values(toolCallsMap),
          tool_call_id: chunk.tool_call_id || currentToolCallId
        };
        onChunk(processedResponse);
      } catch (e) {
        console.error("Error parsing final buffered chunk:", e, "Buffer:", buffer);
      }
    }

    onComplete();
  } catch (error) {
    console.error("API error:", error);
    onError(error as Error);
  }
};