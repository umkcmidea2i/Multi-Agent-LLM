"use client";

import React, { useState, useEffect } from 'react';
import TreeView from "./components/TreeView";
import Toolbar from "./components/Toolbar";
import { MessageNode } from "./types";
import { TreeProvider, useTreeContext } from "./TreeContext";
import ChatContainer from "./components/ChatContainer";
import { fetchTasks, formatTasks, getDefaultVariables } from './systemPromptsApi';
import { v4 as uuidv4 } from 'uuid';
import useBrowserTheme from "./useBrowserTheme";
import "./page.css";

// Initial system message
const initialRootMessage: MessageNode = {
  id: uuidv4(),
  content: {
    role: "root",
    content: 'Root message',
    tool_calls: [],
  },
  children: [],
  parent: null,
  isActive: false,
};

// AppContent component that uses the TreeContext
const AppContent = () => {
  const { loadTree, changeSystemPrompt } = useTreeContext();
  const [isInitializing, setIsInitializing] = useState(true);
  useBrowserTheme();
  
  // Load initial system prompt on mount
  useEffect(() => {
    const loadInitialPrompt = async () => {
      try {
        // Fetch system prompts from API
        const prompts = await fetchTasks();
        
        if (prompts.length > 0) {
          // Get the first prompt and format it with default values
          const defaultPrompt = prompts[0];
          const defaultVars = getDefaultVariables(defaultPrompt);
          const formattedPrompt = formatTasks(defaultPrompt, defaultVars);
          
          // Update the system prompt
          changeSystemPrompt(formattedPrompt);
        }
      } catch (err) {
        console.error('Error loading initial system prompt:', err);
        // Just keep the default prompt if the API fails - no need to change it
      } finally {
        setIsInitializing(false);
      }
    };
    
    loadInitialPrompt();
  }, [changeSystemPrompt]);
  
  // Handle loading a conversation
  const handleLoadConversation = (newRoot: MessageNode) => {
    loadTree(newRoot);
  };
  
  // Handle changing the system prompt
  const handleChangeSystemPrompt = (newPrompt: string) => {
    changeSystemPrompt(newPrompt);
  };
  
  if (isInitializing) {
    return (
      <div className="app-loading">
        <div>Initializing...</div>
      </div>
    );
  }
  
  return (
    <div className="app-container">
      <Toolbar 
        onLoadConversation={handleLoadConversation} 
        onChangeSystemPrompt={handleChangeSystemPrompt}
      />
      <div className="app-main-content">
        <div className="chat-tree">
          <h1>Chat Tree</h1>
          <TreeView />
        </div>
        <div className="chat-view">
          <h1>Chat View</h1>
          <ChatContainer />
        </div>
      </div>
    </div>
  );
};

// Page component with Provider
export default function Home() {
  return (
    <TreeProvider initialRoot={initialRootMessage}>
      <AppContent />
    </TreeProvider>
  );
}
