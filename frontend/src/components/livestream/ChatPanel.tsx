'use client';

import { useEffect, useRef, useState } from 'react';
import { useChat, useParticipants, useRoomContext } from '@livekit/components-react';

export default function ChatPanel() {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const { chatMessages, send, isSending } = useChat();
  const [inputValue, setInputValue] = useState('');
  const participants = useParticipants();
  const room = useRoomContext();

  const getParticipantName = (identity: string) => {
    const participant = participants.find(p => p.identity === identity);
    if (participant) return participant.name || participant.identity;
    if (room.localParticipant.identity === identity) return room.localParticipant.name || 'You';
    return identity;
  };
  
  const formatTime = (timestamp: number | Date) => {
    const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
    
    try {
      return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (error) {
      console.error('Error formatting time:', error);
      return '';
    }
  };
  
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (inputValue.trim()) {
      send(inputValue);
      setInputValue('');
    }
  };
  
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);
  
  return (
    <div className="flex flex-col h-full">
      <div 
        ref={chatContainerRef}
        className="flex-grow overflow-y-auto px-4 py-2 space-y-2 pb-20"
      >
        {chatMessages.map((msg) => {
          const key = typeof msg.timestamp === 'object' && msg.timestamp instanceof Date
            ? msg.timestamp.getTime()
            : typeof msg.timestamp === 'string' || typeof msg.timestamp === 'number'
              ? new Date(msg.timestamp).getTime()
              : Math.random().toString();
              
          return (
            <div key={key} className="group flex flex-col mb-2">
              <div className="flex items-start">
                <div className="font-medium text-sm text-white w-24 truncate">
                  {getParticipantName(msg.from?.identity || 'unknown')}
                </div>
                <div className="ml-2 px-3 py-1 bg-gray-800 rounded-lg text-white text-sm flex-grow">
                  {msg.message}
                </div>
              </div>
              <div className="text-xs text-gray-500 ml-24 mt-1 opacity-0 group-hover:opacity-100 transition-opacity">
                {formatTime(msg.timestamp)}
              </div>
            </div>
          );
        })}
        <div ref={messagesEndRef} />
      </div>
      
      <div className="p-2 border-t border-gray-700">
        <form onSubmit={handleSubmit} className="flex">
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder="Type a message..."
            className="flex-grow bg-gray-800 text-white rounded-l-md px-3 py-2 focus:outline-none"
            disabled={isSending}
          />
          <button
            type="submit"
            disabled={isSending || !inputValue.trim()}
            className="bg-gray-700 hover:bg-gray-600 text-white rounded-r-md px-4 py-2 disabled:opacity-50"
          >
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
