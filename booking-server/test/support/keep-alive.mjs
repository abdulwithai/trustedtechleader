import { after } from 'node:test';

// Request timeouts do not keep Node running by themselves. In the real service the open port does that.
// Without this, Node 22 ends a test file while a test is still waiting for a timeout.
const timer = setInterval(() => {}, 1000);
after(() => clearInterval(timer));
