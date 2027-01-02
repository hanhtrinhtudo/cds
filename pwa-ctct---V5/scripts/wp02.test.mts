import assert from "node:assert/strict";
import {loadingState,successState,errorState,settleSources} from "../src/utils/loadState.ts";
assert.equal(loadingState().status,"loading");assert.equal(successState([]).status,"empty");assert.equal(successState([1]).status,"success");
const stale=errorState(successState([1]),"lỗi");assert.equal(stale.status,"stale");assert.deepEqual(stale.data,[1]);
assert.equal(errorState(undefined).status,"error");
const r=await settleSources({a:Promise.resolve(1),b:Promise.reject(new Error("x"))});assert.equal(r.a.status,"fulfilled");assert.equal(r.b.status,"rejected");
console.log("WP02 LOAD state PASS");
