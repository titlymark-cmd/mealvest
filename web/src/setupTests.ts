import "@testing-library/jest-dom";
import { TextDecoder, TextEncoder } from "util";
import { configure } from "@testing-library/react";

// jsdom (jest 27) lacks these; react-router v7 needs them at import time.
Object.assign(global, { TextEncoder, TextDecoder });

// Jest's 5s default is per test, and a screen test here renders a whole page,
// types into several fields and waits for a mocked request to settle. On a slow
// machine that is frequently over 5s even though nothing is wrong, and the run
// then reports a timeout that hides the real assertion. 30s keeps a genuine hang
// visible while letting a slow machine finish.
jest.setTimeout(30000);

// findBy*/waitFor wait 1s for a mocked request to settle. Under the parallel
// workers of a full run that is easily exceeded while the machine is busy, and
// the failure reads as a missing element rather than "still loading".
configure({ asyncUtilTimeout: 10000 });
