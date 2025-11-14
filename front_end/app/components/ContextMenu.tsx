import React, { useEffect, useRef } from 'react';

interface ContextMenuProps {
  x: number;
  y: number;
  onClose: () => void;
  onEdit: () => void;
  onEditToolCalls?: () => void; // New optional prop for editing tool calls
  onDelete: () => void;
  isEditable?: boolean;
  hasToolCalls?: boolean; // New prop to determine if tool calls option should appear
}

const ContextMenu: React.FC<ContextMenuProps> = ({ 
  x, 
  y, 
  onClose, 
  onEdit, 
  onEditToolCalls,
  onDelete,
  isEditable = true,
  hasToolCalls = false 
}) => {
  const menuRef = useRef<HTMLDivElement>(null);

  // Adjust position if menu would go off-screen
  const adjustedX = Math.min(x, window.innerWidth - 150);
  const adjustedY = Math.min(y, window.innerHeight - 100);

  // Handle clicks outside the menu
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };

    // Add click event listener with a slight delay to prevent immediate closing
    // This gives time for the context menu click event to complete before
    // we start listening for outside clicks
    const timeoutId = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
    }, 100);
    
    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [onClose]);

  const menuItemStyle: React.CSSProperties = {
    padding: '8px 16px',
    cursor: 'pointer',
    fontSize: '14px',
    transition: 'background-color 0.2s',
  };

  const handleItemHover = (e: React.MouseEvent<HTMLDivElement>) => {
    e.currentTarget.style.backgroundColor = '#f0f0f0';
  };

  const handleItemLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    e.currentTarget.style.backgroundColor = 'white';
  };

  const handleItemClick = (handler: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation(); // Stop propagation to prevent unintended closes
    handler();
  };

  return (
    <div 
      ref={menuRef}
      style={{
        position: 'fixed',
        top: `${adjustedY}px`,
        left: `${adjustedX}px`,
        backgroundColor: 'white',
        boxShadow: '0 2px 10px rgba(0, 0, 0, 0.2)',
        borderRadius: '4px',
        zIndex: 1000,
        minWidth: '150px',
        overflow: 'hidden'
      }}
      onClick={(e) => e.stopPropagation()} // Stop click propagation at container level
    >
      {isEditable && (
        <div 
          style={{
          ...menuItemStyle,
          color: '#000000'
        }}
          onClick={handleItemClick(onEdit)}
          onMouseEnter={handleItemHover}
          onMouseLeave={handleItemLeave}
        >
          Edit Content
        </div>
      )}
      
      {/* Only show tool call editing option if the message has tool calls */}
      {hasToolCalls && onEditToolCalls && (
        <div 
          style={{
          ...menuItemStyle,
          color: '#000000'
        }}
          onClick={handleItemClick(onEditToolCalls)}
          onMouseEnter={handleItemHover}
          onMouseLeave={handleItemLeave}
          
        >
          Edit Tool Calls
        </div>
      )}
      
      <div 
        style={{
          ...menuItemStyle,
          color: '#f44336'
        }}
        onClick={handleItemClick(onDelete)}
        onMouseEnter={handleItemHover}
        onMouseLeave={handleItemLeave}
      >
        Delete
      </div>
    </div>
  );
};

export default ContextMenu;