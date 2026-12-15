// `npm start` serves the frontend on :4200 and forwards API calls to ONE node's backend:
// the frontend only ever talks to its own node. Choose which with AUCTION_NODE, e.g.
//   AUCTION_NODE=http://127.0.0.1:4103 npm start
const target = process.env.AUCTION_NODE ?? 'http://127.0.0.1:4101';
export default { '/api': { target, secure: false, changeOrigin: true } };
