// Where the server is and who the app is to Google. Neither is a secret. While SERVER is empty,
// playing against people on other devices is hidden. The server reads this file too.
export const SERVER = 'https://chempion-chess.shoirbekabdurahmonov6.workers.dev';
export const GOOGLE_CLIENT = '380277512707-0qar86qs8pj2ap33bttlj2lcrun5rkio.apps.googleusercontent.com';
export const SITES = ['https://shoirbekabdurahmonov6-tech.github.io'];       // pages that may use the server
export const PROTOCOL = 1;                   // raise it when older copies of the app can no longer talk to the server
export const HERE = '{"t":"here"}';          // a spectator's sign of life; the server answers it without waking the room
