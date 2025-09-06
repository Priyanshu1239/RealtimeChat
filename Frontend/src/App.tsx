import React from "react";
import WebSocketClient from "./chat/WebSocketClient";

const App: React.FC = () => {
  return (
    <div>
      <WebSocketClient />
    </div>
  );
};

export default App;
