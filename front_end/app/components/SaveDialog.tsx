import React, { useState, useRef, useEffect } from 'react';
import './SaveDialog.css';

interface SaveDialogProps {
  onSave: (title: string) => void;
  onCancel: () => void;
}

const SaveDialog: React.FC<SaveDialogProps> = ({ onSave, onCancel }) => {
  const [title, setTitle] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.focus();
    }

    const handleClickOutside = (e: MouseEvent) => {
      if (dialogRef.current && !dialogRef.current.contains(e.target as Node)) {
        onCancel();
      }
    };

    const timeoutId = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
    }, 100);

    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [onCancel]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim()) {
      onSave(title);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onCancel();
    }
  };

  return (
    <div className="save-dialog-overlay" onKeyDown={handleKeyDown}>
      <div ref={dialogRef} className="save-dialog-container">
        <h2 className="save-dialog-title">Save Conversation</h2>
        <form onSubmit={handleSubmit}>
          <div className="save-dialog-group">
            <label htmlFor="conversation-title" className="save-dialog-label">
              Title:
            </label>
            <input
              id="conversation-title"
              ref={inputRef}
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="save-dialog-input"
              placeholder="Enter a title for this conversation"
            />
          </div>
          <div className="save-dialog-buttons">
            <button type="button" onClick={onCancel} className="cancel-button">
              Cancel
            </button>
            <button type="submit" disabled={!title.trim()} className="save-button">
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default SaveDialog;
