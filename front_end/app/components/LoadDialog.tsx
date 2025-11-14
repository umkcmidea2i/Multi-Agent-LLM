import React, { useState, useEffect, useRef } from 'react';
import { listConversations, deleteConversation } from '../conversationApi';
import './LoadDialog.css';

interface Conversation {
  id: string;
  title: string;
  createdAt: string;
}

interface LoadDialogProps {
  onLoad: (id: string) => void;
  onCancel: () => void;
}

const LoadDialog: React.FC<LoadDialogProps> = ({ onLoad, onCancel }) => {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  
  const dialogRef = useRef<HTMLDivElement>(null);
  
  // Fetch the list of conversations when the dialog opens
  useEffect(() => {
    const fetchConversations = async () => {
      try {
        setIsLoading(true);
        const data = await listConversations();
        setConversations(data);
        setError(null);
      } catch (err) {
        setError('Failed to load conversations. Please try again.');
        console.error('Error loading conversations:', err);
      } finally {
        setIsLoading(false);
      }
    };
    
    fetchConversations();
  }, []);
  
  // Handle clicks outside the dialog
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dialogRef.current && !dialogRef.current.contains(e.target as Node)) {
        onCancel();
      }
    };
    
    // Add event listener with a slight delay
    const timeoutId = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
    }, 100);
    
    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [onCancel]);
  
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onCancel();
    }
  };
  
  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent selecting the row
    
    try {
      await deleteConversation(id);
      // Update the conversation list after successful deletion
      setConversations(conversations.filter(conv => conv.id !== id));
    } catch (err) {
      console.error('Error deleting conversation:', err);
      alert('Failed to delete conversation. Please try again.');
    }
  };
  
  // Format date string
  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleString();
  };
  
  return (
    <div className="load-dialog-overlay" onKeyDown={handleKeyDown}>
      <div ref={dialogRef} className="load-dialog-container">
        <h2 className="load-dialog-title">Load Conversation</h2>
        
        <div className="load-dialog-content">
          {isLoading ? (
            <div className="load-dialog-message">Loading...</div>
          ) : error ? (
            <div className="load-dialog-error">{error}</div>
          ) : conversations.length === 0 ? (
            <div className="load-dialog-message">
              No saved conversations found.
            </div>
          ) : (
            <table className="load-dialog-table">
              <thead>
                <tr>
                  <th className="load-dialog-table-header">Title</th>
                  <th className="load-dialog-table-header">Created</th>
                  <th className="load-dialog-table-header load-dialog-action-header">Actions</th>
                </tr>
              </thead>
              <tbody>
                {conversations.map((conversation) => (
                  <tr 
                    key={conversation.id}
                    onClick={() => setSelectedId(conversation.id)}
                    className={`load-dialog-row ${selectedId === conversation.id ? 'selected' : ''}`}
                  >
                    <td className="load-dialog-cell">{conversation.title}</td>
                    <td className="load-dialog-cell">{formatDate(conversation.createdAt)}</td>
                    <td className="load-dialog-cell load-dialog-action">
                      <button
                        onClick={(e) => handleDelete(conversation.id, e)}
                        className="load-dialog-delete-button"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        
        <div className="load-dialog-buttons">
          <button onClick={onCancel} className="load-dialog-cancel-button">
            Cancel
          </button>
          <button
            onClick={() => selectedId && onLoad(selectedId)}
            disabled={!selectedId}
            className="load-dialog-load-button"
          >
            Load
          </button>
        </div>
      </div>
    </div>
  );
};

export default LoadDialog;
