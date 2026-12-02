// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`, Gladys 5.1+).
//
// - check_device: search the network now (or reuse a search of the last ten
//   seconds) and tell whether a device is on, so a scene does not act on a
//   state up to one search interval old ("is the TV on before I send it a
//   notification?"). The state of the device is updated on the way.
//
// Outputs are numbers (1/0), not booleans: the core's "Continue only if"
// compares with ===, and its value field only produces numbers and strings
// (Gladys 5.2.0).
// -----------------------------------------------------------------------------

import { ActionFailure, SEARCH_UNAVAILABLE } from './messages.js';

export const SCENE_ACTIONS = {
  async check_device(tracker, { fields }) {
    const id = tracker.idOfDevice(fields.device);
    const ids = await tracker.freshSearch();
    if (ids === null) {
      throw new ActionFailure(SEARCH_UNAVAILABLE);
    }
    const view = tracker.view(id);
    const outputs = {
      online: ids.has(id) || view.online === true ? 1 : 0,
      answered_now: ids.has(id) ? 1 : 0,
    };
    if (view.address) {
      outputs.address = view.address;
    }
    if (view.lastSeen !== null) {
      outputs.seconds_since_answer = Math.max(
        0,
        Math.round((tracker.now() - view.lastSeen) / 1000),
      );
    }
    return outputs;
  },
};
