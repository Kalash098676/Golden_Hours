// Prints a new PUSH_PRIVATE_KEY. Changing it later means that every phone has to turn alerts on again.
import { newPushKey } from '../src/sim/push.js';
console.log(`PUSH_PRIVATE_KEY=${newPushKey()}`);
