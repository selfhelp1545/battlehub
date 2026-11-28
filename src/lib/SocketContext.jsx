import React, { createContext, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext';

const SocketContext = createContext(null);

export const useSocket = () => {
  return useContext(SocketContext);
};

export const SocketProvider = ({ children }) => {
  const [socket, setSocket] = useState(null);
  const { user } = useAuth(); // Hum check karenge ki user logged in hai ya nahi

  useEffect(() => {
    const socketUrl = import.meta.env.VITE_SOCKET_URL;
    if (!socketUrl) {
      setSocket(null);
      return;
    }

    if (user?.id) {
      const socketInstance = io(socketUrl, {
        query: {
          userId: user.id
        },
        transports: ['websocket']
      });

      setSocket(socketInstance);

      socketInstance.on('connect', () => {
        console.log('[Socket] Connected to Live Engine! ID:', socketInstance.id);
      });

      socketInstance.on('disconnect', () => {
        console.log('[Socket] Disconnected from Live Engine');
      });

      // Cleanup function: Jab user logout ho ya app band ho toh connection cut kar do
      return () => {
        socketInstance.disconnect();
      };
    }
  }, [user]);

  return (
    <SocketContext.Provider value={{ socket }}>
      {children}
    </SocketContext.Provider>
  );
};
