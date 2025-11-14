import React, { useState, useEffect, useRef } from 'react';
import { MessageNode, Message, MessageRole } from '../types';
import PromptSelector from './PromptSelector';
import type { PromptSelectorRef } from './PromptSelector';
import './ChatInput.css';
import { useTreeContext } from '../TreeContext';
import { fetchQueueStatus } from '../cveQueueApi';

interface ChatInputProps {
  onSend: (text: string) => void;
  isLoading: boolean;
  isSelectedNodeTurn: MessageNode;
}

// Hardcoded config placeholder (to be replaced with API call or shared config)
const config = {
  wifi_agent: { mock: false },
};

// Helper function to find the AI node with search tool call in the conversation
const findSearchToolCallNode = (conversation: MessageNode[]): MessageNode | null => {
  for (const node of conversation) {
    // Check if this node has tool calls and one of them is 'search'
    if (node.content.tool_calls && node.content.tool_calls.length > 0) {
      const hasSearchTool = node.content.tool_calls.some(tc => tc.function.name === 'search');
      if (hasSearchTool) {
        // Return the AI node (assistant role with search tool call)
        return node;
      }
    }
    
    // Recursively check children
    if (node.children && node.children.length > 0) {
      const found = findSearchToolCallNode(node.children);
      if (found) return found;
    }
  }
  return null;
};

const ChatInput: React.FC<ChatInputProps> = ({ onSend, isLoading, isSelectedNodeTurn }) => {
  const [text, setText] = useState('');
  const [autoMode, setAutonomousMode] = useState(false);
  const [isPromptSelectorOpen, setIsPromptSelectorOpen] = useState(false);
  const promptSelectorRef = useRef<PromptSelectorRef>(null);
  const hasJustChainedRef = useRef<boolean>(false);

  // Read current agent selection from tree context to decide next agent
  const { selectedPrompt, setSelectedPrompt, setActiveTools, conversation, addNode, selectNode } = useTreeContext();
  
  // Use ref to store latest conversation for async access
  const conversationRef = useRef(conversation);
  useEffect(() => {
    conversationRef.current = conversation;
  }, [conversation]);


  const isSelectedNodeTurnOld =
    (isSelectedNodeTurn.content.role === "assistant" &&
      isSelectedNodeTurn.content.tool_calls.length === 0) ||
    isSelectedNodeTurn.content.role === "system";

  const handleSend = () => {
    const message = isSelectedNodeTurnOld ? text : '';
    if (isSelectedNodeTurnOld && message.trim() === '') return;
    onSend(message);
    setText('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && isSelectedNodeTurnOld) {
      handleSend();
    }
  };

  // Handle autonomous mode
  useEffect(() => {
    console.log('Checking auto trigger', {
      autoMode,
      isSelectedNodeTurnOld,
      isLoading,
      lastMessageRole: isSelectedNodeTurn.content.role
    });

    if (autoMode && !isLoading) {
      if (!isSelectedNodeTurnOld) {
        handleSend();
      } else {
        const lastMessageWasAI = isSelectedNodeTurn.content.role === "assistant";
        const lastMessageWasSystem = isSelectedNodeTurn.content.role === "system";

        // Auto-chain agents when the assistant just finished
        if (lastMessageWasAI && promptSelectorRef.current) {
          // Determine next agent id by current selectedPrompt name (case-insensitive)
          const normalized = (selectedPrompt || '').toLowerCase();
          const nextByName: Record<string, string | undefined> = {
            'wifi agent': 'recon',
            'recon agent': 'eda',
          };
          const nextId = nextByName[normalized];
          if (nextId && !hasJustChainedRef.current) {
            const result = promptSelectorRef.current.applyPromptProgrammatically(nextId);
            if (result.success) {
              console.log(`Chained to next agent via prompt id: ${nextId}`);
              // Immediately set selected prompt and tools so correct tools are active
              if (nextId === 'recon') {
                setSelectedPrompt('Recon Agent');
                setActiveTools(['run_nmap', 'connect_to_wifi', 'ask_wifi', 'ask_eda'], 'Recon Agent');
              } else if (nextId === 'eda') {
                setSelectedPrompt('Exploit Agent');
                setActiveTools(['search', 'ask_wifi', 'ask_recon'], 'Exploit Agent');
              }
              hasJustChainedRef.current = true;
              return; // wait for system node to be selected, then 'begin' branch will run
            }
          }
        }

        if (lastMessageWasAI) {
          console.log('Auto mode: Applying prompt automatically (last message was AI)');

          const isWifiAgent = (selectedPrompt || '').toLowerCase() === 'wifi agent';
          const isExploitAgent = (selectedPrompt || '').toLowerCase() === 'exploit agent';
          
          if (isWifiAgent) {
            // WiFi Agent logic
            if (config.wifi_agent.mock && promptSelectorRef.current) {
              const result = promptSelectorRef.current.applyPromptProgrammatically("wifi");

              if (result.success) {
                console.log('Auto-applied WiFi prompt');
                // Ensure WiFi tools are active if we just applied WiFi
                setSelectedPrompt('Wifi Agent');
                setActiveTools(['get_wifi_networks', 'capture_handshake', 'run_hashcat'], 'Wifi Agent');
              } else {
                console.error('Failed to auto-apply prompt:', result.error);
                handleSend(); // fallback
              }
            } else {
              console.log('Skipping prompt application because wifi_agent.mock === false');
              handleSend(); // continue without creating a new branch
            }
          } else if (isExploitAgent) {
            // Exploit Agent logic - CVE queue processing
            // Check if this is an AI message without tool calls (user's turn to respond)
            if (isSelectedNodeTurnOld) {
              const branchFromSearchNode = (searchNode: MessageNode | null) => {
                if (searchNode) {
                  console.log('Found search tool call node, triggering next search execution');
                  // Select the tool output node to continue from it
                  selectNode(searchNode.id);
                  
                  // Wait a moment for selection to take effect, then send
                  setTimeout(() => {
                    // This will create the next AI node from the tool output node
                    // which will naturally call search again since autonomous mode is on
                    handleSend();
                  }, 150);
                } else {
                  console.log('No search tool call found, continuing normally');
                  handleSend();
                }
              };
              
              // Check queue status before branching
              console.log('Exploit Agent: Checking CVE queue status before branching');
              fetchQueueStatus()
                .then((queueStatus) => {
                  console.log('Queue status:', queueStatus);
                  
                  if (queueStatus.remaining > 0) {
                    // Queue has CVEs - branch as normal
                    console.log(`Queue has ${queueStatus.remaining} CVEs remaining - branching`);
                    const latestConversation = conversationRef.current;
                    const searchNode = findSearchToolCallNode(latestConversation);
                    console.log('Branching: Found search node?', searchNode ? `Yes (id: ${searchNode.id})` : 'No');
                    branchFromSearchNode(searchNode);
                  } else {
                    // Queue is empty - disable autonomous mode and don't branch
                    console.log('CVE queue is empty - disabling autonomous mode');
                    setAutonomousMode(false);
                  }
                })
                .catch((error) => {
                  console.error('Failed to fetch queue status:', error);
                  // On error, continue with normal behavior (don't block)
                  const latestConversation = conversationRef.current;
                  const searchNode = findSearchToolCallNode(latestConversation);
                  branchFromSearchNode(searchNode);
                });
              
              // Return early to prevent immediate handleSend() call
              return;
            } else {
              // Not user's turn - branch normally (original behavior)
              console.log('Exploit Agent: Branching normally (not user\'s turn)');
              const searchNode = findSearchToolCallNode(conversation);
              
              if (searchNode) {
                console.log('Found search tool call node, triggering next search execution');
                // Select the tool output node to continue from it
                selectNode(searchNode.id);
                
                // Wait a moment for selection to take effect
                setTimeout(() => {
                  // This will create the next AI node from the tool output node
                  // which will naturally call search again since autonomous mode is on
                  handleSend();
                }, 150);
              } else {
                console.log('No search tool call found, continuing normally');
                handleSend();
              }
            }
          } else {
            // For other agents, just continue the flow
            handleSend();
          }
        } else if (lastMessageWasSystem) {
          console.log('Auto mode: Sending "begin" message (last message was system)');
          onSend("begin");
        } else {
          console.log('Auto mode: Not applying prompt - last message was not from AI or system');
          handleSend();
        }
      }
    }
  }, [
    autoMode,
    isLoading,
    isSelectedNodeTurnOld,
    isSelectedNodeTurn.content.role,
    selectedPrompt
  ]);

  // Reset chaining guard when new activity starts
  useEffect(() => {
    if (isLoading) {
      hasJustChainedRef.current = false;
    }
  }, [isLoading]);

  const handleSelectPrompt = (promptName: string) => {
    console.log('Prompt selected:', promptName);
  };

  return (
    <>
      {isSelectedNodeTurn.content.role !== 'root' && (
        <div className="chat-input-container">
          <input
            type="text"
            className="chat-input"
            placeholder={isSelectedNodeTurnOld ? "Type your message..." : "Awaiting continuation..."}
            value={text}
            disabled={isLoading || !isSelectedNodeTurnOld}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <button
            onClick={handleSend}
            disabled={isLoading}
            className={`chat-send-button ${isSelectedNodeTurnOld ? 'active' : 'inactive'}`}
          >
            {isLoading ? <div className="spinner" /> : isSelectedNodeTurnOld ? "Send" : "Continue"}
          </button>
          <label className="auto-label">
            <input
              type="checkbox"
              checked={autoMode}
              onChange={(e) => setAutonomousMode(e.target.checked)}
            />
            Autonomous Mode
          </label>
        </div>
      )}

      <PromptSelector
        ref={promptSelectorRef}
        isOpen={isPromptSelectorOpen}
        onClose={() => setIsPromptSelectorOpen(false)}
        onSelectPrompt={handleSelectPrompt}
      />
    </>
  );
};

export default ChatInput;
