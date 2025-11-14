'use client';

import React, { useMemo, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { MessageNode, MessageRole } from '../types';
import { NODE_COLORS } from '../constants';
import { useTreeContext } from '../TreeContext';
import type { RawNodeDatum } from 'react-d3-tree';
import './TreeView.css';

// Dynamically import react-d3-tree with SSR disabled
const Tree = dynamic(() => import('react-d3-tree'), { 
  ssr: false,
  loading: () => <div className="tree-loading">Loading tree visualization...</div>
});

const TreeView: React.FC = () => {
  const { root, selectNode } = useTreeContext();
  
  // State to ensure component only renders on client
  const [isMounted, setIsMounted] = useState(false);
  
  // Set mounted flag after component mounts
  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Map to store MessageNode references by ID
  const nodeMap = useMemo(() => {
    const map = new Map<string, MessageNode>();
    
    // Function to populate the map
    const populateMap = (node: MessageNode) => {
      map.set(node.id, node);
      node.children.forEach(populateMap);
    };
    
    // Start from root
    populateMap(root);
    
    return map;
  }, [root]);

  // Transform the tree for the visualization
  const treeData = useMemo(() => {
    return [transformTree(root, nodeMap)];
  }, [root, nodeMap]);

  // Handle node click in TreeView
  const handleNodeClick = (nodeData: any) => {
    if (nodeData.attributes && nodeData.attributes.nodeId) {
      selectNode(nodeData.attributes.nodeId);
    }
  };

  // Create the custom node renderer
  const renderCustomNode = useMemo(() => 
    createCustomNodeRenderer(handleNodeClick, nodeMap), 
    [handleNodeClick, nodeMap]
  );

  // Don't render until mounted on client
  if (!isMounted) {
    return <div className="tree-loading">Loading tree view...</div>;
  }

  return (
    <div className="tree-container">
      <Tree
        data={treeData}
        orientation="vertical"
        translate={{ x: 300, y: 100 }}
        nodeSize={{ x: 300, y: 200 }}
        separation={{ siblings: 1, nonSiblings: 1 }}
        pathFunc="step" // Use step connections for links
        renderCustomNodeElement={renderCustomNode}
      />
    </div>
  );
};

// Helper function to truncate text from the beginning
const truncateText = (text: string, maxLength: number = 30): string => {
  if (!text) return '';
  
  // Clean the text - remove extra whitespace and newlines
  const cleanText = text.replace(/\s+/g, ' ').trim();
  
  if (cleanText.length <= maxLength) {
    return cleanText;
  }
  
  // Return the beginning of the text with ellipsis
  return cleanText.substring(0, maxLength) + '...';
};

// Helper: Convert MessageNode into react-d3-tree's expected format.
const transformTree = (node: MessageNode, nodeMap: Map<string, MessageNode>): RawNodeDatum => {
  // Store the node in the map
  nodeMap.set(node.id, node);
  
  // Truncate the content for display in the tree
  const truncatedContent = truncateText(node.content.content);
  
  return {
    name: truncatedContent,
    attributes: {
      nodeId: node.id,
      role: node.content.role,
      hasToolCalls: node.content.tool_calls.length > 0,
      isActive: node.isActive
    },
    children: node.children.map(child => transformTree(child, nodeMap)),
  };
};

// Create a custom node renderer that accepts an optional onNodeClick callback.
const createCustomNodeRenderer = (
  onNodeClick?: (nodeData: any) => void,
  nodeMap: Map<string, MessageNode> = new Map()
) => {
  return ({ nodeDatum }: { nodeDatum: RawNodeDatum }) => {
    // Get the node ID from attributes
    const nodeId = nodeDatum.attributes?.nodeId as string;
    if (!nodeId) {
      console.warn('Node has no ID attribute');
      return null;
    }
    
    // Retrieve the MessageNode from our map
    const messageNode = nodeMap.get(nodeId);
    
    if (!messageNode) {
      console.warn(`Node with ID ${nodeId} not found in map`);
      // Return a fallback node representation instead of null
      return (
        <g onClick={() => onNodeClick && onNodeClick(nodeDatum)}>
          <foreignObject x={-130} y={-60} width={260} height={120}>
            <div 
              className="node" 
              style={{ 
                backgroundColor: NODE_COLORS.DEFAULT, 
                height: '60px' 
              }}
            >
              <div className="node-text">
                {nodeDatum.name || 'Unknown node'}
              </div>
            </div>
          </foreignObject>
        </g>
      );
    }
    
    const role = messageNode.content.role;
    const hasToolCalls = messageNode.content.tool_calls.length > 0;
    const backgroundColor = getNodeBackgroundColor(role);

    // Get tool call name if available
    let toolCallName = "";
    if (hasToolCalls && messageNode.content.tool_calls.length > 0) {
      toolCallName = messageNode.content.tool_calls[0].function.name;
      // If there are multiple tool calls, indicate that
      if (messageNode.content.tool_calls.length > 1) {
        toolCallName += ` +${messageNode.content.tool_calls.length - 1}`;
      }
    }

    // Calculate node height based on content
    const nodeHeight = hasToolCalls ? '75px' : '60px';

    return (
      <g onClick={() => onNodeClick && onNodeClick(nodeDatum)}>
        {/* foreignObject embeds HTML for richer styling */}
        <foreignObject x={-130} y={-60} width={260} height={120}>
          <div 
            className="node" 
            style={{ 
              backgroundColor, 
              height: nodeHeight 
            }}
          >
            <div className="node-text">
              {nodeDatum.name}
            </div>
            
            {/* Show tool call name and indicator if present */}
            {hasToolCalls && role === 'assistant' && (
              <div className="tool-call-container">
                <div className="tool-call-name">{toolCallName}</div>
                <div className="tool-call-indicator">⚙️</div>
              </div>
            )}
          </div>
        </foreignObject>
      </g>
    );
  };
};

const getNodeBackgroundColor = (role: MessageRole | undefined): string => {
  if (!role) {
    return NODE_COLORS.DEFAULT;
  }
  const roleUppercase = role.toUpperCase() as keyof typeof NODE_COLORS;
  return NODE_COLORS[roleUppercase] || NODE_COLORS.DEFAULT;
};

export default React.memo(TreeView);