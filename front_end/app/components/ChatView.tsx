import React, { useState, useRef, useEffect } from 'react';
import { MessageNode, MessageRole, ToolCall } from '../types';
import { NODE_COLORS } from '../constants';
import ContextMenu from './ContextMenu';
import ToolCallEditor from './ToolCallEditor';
import { useTreeContext } from '../TreeContext';
import './ChatView.css';

interface ChatViewProps {
  conversation: MessageNode[];
}

const ChatView: React.FC<ChatViewProps> = ({ conversation = [] }) => {
  // Reference to the chat container for scrolling
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const { editNode, editToolCalls, deleteNode } = useTreeContext();
  const [contextMenu, setContextMenu] = useState<{
    visible: boolean;
    x: number;
    y: number;
    nodeId: string;
    isEditable: boolean;
  }>({
    visible: false,
    x: 0,
    y: 0,
    nodeId: '',
    isEditable: false
  });
  
  const [editingNode, setEditingNode] = useState<{
    nodeId: string;
    content: string;
  } | null>(null);
  
  // New state for tool call editing
  const [editingToolCalls, setEditingToolCalls] = useState<{
    nodeId: string;
    toolCalls: ToolCall[];
  } | null>(null);
  
  const editInputRef = useRef<HTMLTextAreaElement>(null);
  const isNearBottomRef = useRef(true);

  useEffect(() => {
    const container = chatContainerRef.current;
    if (!container) return;

    const handleScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = container;
      const threshold = 50; // 50 pixels from the bottom of the screen will auto-scroll
      const isNearBottom = scrollHeight - (scrollTop + clientHeight) <= threshold;
      isNearBottomRef.current = isNearBottom;
    };

    container.addEventListener('scroll', handleScroll);
    return () => container.removeEventListener('scroll', handleScroll);
  }, []);

  // Reset internal state when conversation changes
  useEffect(() => {
    // If we have an editingNode but it's no longer in the conversation, cancel editing
    if (editingNode) {
      const nodeExists = conversation.some(node => node.id === editingNode.nodeId);
      if (!nodeExists) {
        setEditingNode(null);
      }
    }
    
    // Don't automatically close context menu when conversation changes
    // Only close it if the node no longer exists
    if (contextMenu.visible) {
      const nodeExists = conversation.some(node => node.id === contextMenu.nodeId);
      if (!nodeExists) {
        setContextMenu(prev => ({ ...prev, visible: false }));
      }
    }
  }, [conversation, editingNode, contextMenu.visible, contextMenu.nodeId]);
  
  // Scroll to bottom when conversation changes or grows
  useEffect(() => {
    scrollToBottom();
  }, [conversation]);
  
  // Set up a mutation observer to detect content changes (for streaming messages)
  useEffect(() => {
    if (!chatContainerRef.current) return;
    
    // Create a mutation observer to watch for content changes
    const observer = new MutationObserver((mutations) => {
      // If we detect changes to the content, scroll to bottom
      scrollToBottom();
    });
    
    // Start observing the chat container for any changes to its children
    observer.observe(chatContainerRef.current, {
      childList: true,      // Watch for changes to the direct children
      subtree: true,        // Watch the entire subtree
      characterData: true,  // Watch for changes to text content
    });
    
    // Clean up observer on component unmount
    return () => {
      observer.disconnect();
    };
  }, []);
  
  // Function to scroll to the bottom of the chat
  const scrollToBottom = () => {
    if (chatContainerRef.current && isNearBottomRef.current) {
      // Use requestAnimationFrame to ensure DOM updates before scrolling
      requestAnimationFrame(() => {
        if (chatContainerRef.current) {
          const { scrollHeight, clientHeight } = chatContainerRef.current;
          const maxScrollTop = scrollHeight - clientHeight;
          chatContainerRef.current.scrollTop = maxScrollTop > 0 ? maxScrollTop : 0;
        }
      });
    }
  };

  // Focus the edit input when it appears and adjust its height
  React.useEffect(() => {
    if (editingNode && editInputRef.current) {
      // Focus the textarea
      editInputRef.current.focus();
      
      // Adjust height to fit content
      adjustTextareaHeight(editInputRef.current);
    }
  }, [editingNode]);
  
  // Function to adjust textarea height based on content
  const adjustTextareaHeight = (textarea: HTMLTextAreaElement) => {
    if (!textarea) return;
    
    // Reset height to ensure we get the right scrollHeight
    textarea.style.height = 'auto';
    
    // Set the height to match content, with a maximum height
    const maxHeight = 400; // Maximum height in pixels
    const newHeight = Math.min(textarea.scrollHeight, maxHeight);
    textarea.style.height = newHeight + 'px';
  };

  const handleContextMenu = (e: React.MouseEvent, node: MessageNode) => {
    e.preventDefault();
    e.stopPropagation(); // Stop the event from propagating to document
    
    // All messages are now editable
    const isEditable = true;
    
    // First close any existing context menu
    setContextMenu(prev => ({
      ...prev,
      visible: false
    }));
    
    // Then open new context menu with a slight delay
    // This prevents issues with click events
    setTimeout(() => {
      setContextMenu({
        visible: true,
        x: e.clientX,
        y: e.clientY,
        nodeId: node.id,
        isEditable
      });
    }, 10);
  };

  // Handle double-click to edit message
  const handleDoubleClick = (node: MessageNode) => {
    // Start editing this node
    setEditingNode({
      nodeId: node.id,
      content: node.content.content
    });
    
    // Close any open context menu
    if (contextMenu.visible) {
      setContextMenu(prev => ({ ...prev, visible: false }));
    }
  };

  const handleCloseContextMenu = () => {
    setContextMenu(prev => ({ ...prev, visible: false }));
  };

  const handleEdit = () => {
    const node = conversation.find(n => n.id === contextMenu.nodeId);
    if (node) {
      setEditingNode({
        nodeId: node.id,
        content: node.content.content
      });
    }
    handleCloseContextMenu();
  };

  // New handler for editing tool calls
  const handleEditToolCalls = () => {
    const node = conversation.find(n => n.id === contextMenu.nodeId);
    if (node && node.content.tool_calls.length > 0) {
      setEditingToolCalls({
        nodeId: node.id,
        toolCalls: [...node.content.tool_calls] // Make a copy of the tool calls array
      });
    }
    handleCloseContextMenu();
  };
  
  // Handle saving edited tool calls
  const handleSaveToolCalls = (nodeId: string, newToolCalls: ToolCall[]) => {
    console.log("Saving tool calls for node:", nodeId, "with new tool calls:", newToolCalls);
    editToolCalls(nodeId, newToolCalls);
    setEditingToolCalls(null);
  };
  
  // Handle canceling tool call edit
  const handleCancelToolCallEdit = () => {
    setEditingToolCalls(null);
  };

  const handleDelete = () => {
    deleteNode(contextMenu.nodeId);
    handleCloseContextMenu();
  };

  const handleSaveEdit = (nodeId: string, newContent: string) => {
    console.log("Saving edit for node:", nodeId, "with new content:", newContent);
    editNode(nodeId, newContent);
    setEditingNode(null);
    
    // Force a re-render by setting a small timeout
    setTimeout(() => {
      console.log("After edit, conversation:", conversation);
      // Scroll to bottom after edit is applied
      scrollToBottom();
    }, 100);
  };

  const handleCancelEdit = () => {
    setEditingNode(null);
  };

  return (
    <div ref={chatContainerRef} className="chat-container">
      {conversation && conversation.length > 0 ? (
        conversation.map((node) => {
          // Get background color from constants
          const roleUppercase = node.content.role.toUpperCase() as keyof typeof NODE_COLORS;
          const bgColor = NODE_COLORS[roleUppercase] || NODE_COLORS.DEFAULT;
          
          // Get role display name
          const roleName = node.content.role.charAt(0).toUpperCase() + node.content.role.substr(1).toLowerCase();
          
          // Check if this node is being edited
          const isEditing = editingNode?.nodeId === node.id;
          
          return (
            <div key={node.id} className="message-container">
              {/* Role header */}
              <div className="role-header">
                {roleName}
              </div>
              
              {/* Message content */}
              <div
                className="message-content"
                style={{ backgroundColor: bgColor }}
                onContextMenu={(e) => handleContextMenu(e, node)}
                onDoubleClick={() => handleDoubleClick(node)}
                onMouseDown={(e) => {
                  // If right mouse button, prevent default to ensure clean context menu
                  if (e.button === 2) {
                    e.preventDefault();
                  }
                }}
              >
                {isEditing ? (
                  <div>
                    <textarea
                      ref={editInputRef}
                      value={editingNode.content}
                      onChange={(e) => {
                        setEditingNode({
                          ...editingNode,
                          content: e.target.value
                        });
                        
                        // Auto-resize the textarea as user types
                        adjustTextareaHeight(e.target as HTMLTextAreaElement);
                      }}
                      className="edit-textarea"
                    />
                    
                    {/* If node has tool calls, show a message that they won't be modified */}
                    {node.content.tool_calls && node.content.tool_calls.length > 0 && (
                      <div className="tool-calls-notice">
                        Note: Tool calls will be preserved and not affected by this edit.
                      </div>
                    )}
                    
                    <div className="edit-buttons-container">
                      <button
                        onClick={() => handleCancelEdit()}
                        className="cancel-button"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => handleSaveEdit(node.id, editingNode.content)}
                        className="save-button"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="message-text">
                      {node.content.content}
                    </div>
                    
                    {node.content.tool_calls && node.content.tool_calls.length > 0 && (
                      <div className="tool-calls-container">
                        {node.content.tool_calls.map((call) => (
                          <div key={call.id}>
                            <strong>{call.function.name}</strong>: {JSON.stringify(call.function.arguments)}
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })
      ) : (
        <div className="message-container">
          <div className="role-header">System</div>
          <div className="message-content" style={{ backgroundColor: NODE_COLORS.DEFAULT }}>
            <div className="message-text">No messages yet.</div>
          </div>
        </div>
      )}
      
      {contextMenu.visible && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          onClose={handleCloseContextMenu}
          onEdit={handleEdit}
          onEditToolCalls={handleEditToolCalls}
          onDelete={handleDelete}
          isEditable={contextMenu.isEditable}
          hasToolCalls={
            // Check if the selected node has tool calls
            (conversation
              .find(node => node.id === contextMenu.nodeId)
              ?.content.tool_calls?.length ?? 0) > 0
          }
        />
      )}
      
      {/* Render the tool call editor if we're editing tool calls */}
      {editingToolCalls && (
        <ToolCallEditor
          toolCalls={editingToolCalls.toolCalls}
          onSave={(newToolCalls) => handleSaveToolCalls(editingToolCalls.nodeId, newToolCalls)}
          onCancel={handleCancelToolCallEdit}
        />
      )}
    </div>
  );
};

export default ChatView;