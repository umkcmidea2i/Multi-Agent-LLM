import React from 'react';
import ChatView from './ChatView';
import ChatInput from './ChatInput';
import { useTreeContext } from '../TreeContext';

const ChatContainer: React.FC = () => {
  const { conversation, handleSend, isLoading, isSelectedNodeTurn } = useTreeContext();

  return (
    <>
      <div style={{ flex: 1, overflowY: "auto" }}>
        <ChatView conversation={conversation} />
      </div>
      <ChatInput
        onSend={handleSend}
        isLoading={isLoading}
        isSelectedNodeTurn={isSelectedNodeTurn}
      />
    </>
  );
};

export default ChatContainer;