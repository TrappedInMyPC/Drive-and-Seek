// Settings for online play. Change APP_ID if you make your own version, so its lobbies stay separate.
export const APP_ID = 'drive-and-seek-v2';

// Public MQTT brokers that pass messages between players (encrypted with the lobby code).
// The first one that two players share is used for driving; the others are spares.
// They are free, shared services meant for small projects. If the game gets busy, run your own and list it here.
export const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://mqtt.eclipseprojects.io:443/mqtt',              // standard web port, for strict networks
  'wss://public:public@public.cloud.shiftr.io',          // standard web port too
];

// Optional TURN servers for direct links, for example:
// { urls: 'turn:turn.example.com:3478', username: 'name', credential: 'password' }
export const TURN_SERVERS = [];
