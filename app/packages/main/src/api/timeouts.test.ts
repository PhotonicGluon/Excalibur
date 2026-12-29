import { beforeEach, describe, expect, test, vi } from "vitest";

import { fakeAuth } from "../test/fakes";
import { checkAPIUrl } from "./api-checks";
import { getNewToken } from "./auth/token";
import { popFetch, timedFetch } from "./fetch";
import { checkDirs, checkItems, checkNames } from "./files/checks";
import { getCount } from "./files/count";
import { deleteItems } from "./files/delete";
import { downloadFile } from "./files/file/download";
import { mkdir } from "./files/folder/create";
import { listdir } from "./files/folder/list";
import { getSubtree } from "./files/folder/subtree";
import { getAllItems } from "./files/get-all";
import { moveItems } from "./files/move";
import { fillNames, getPendingNames, hasPendingNames } from "./files/names";
import { renameItems } from "./files/rename";
import { getLatestAttestation } from "./merkle/attestation";
import { LARGE_OPERATION_TIMEOUT } from "./merkle/consts";
import { getContentMACInputs } from "./merkle/content-mac";
import { getDirtyItems, hasDirtyItems } from "./merkle/dirty";
import { beginMigration, completeMigration, fillMigration } from "./merkle/migrate";
import { applyMutation } from "./merkle/mutate";
import { getInclusionProof } from "./merkle/proof";
import { getVaultState } from "./merkle/state";
import { getAuthInfo } from "./users/auth-info";
import { editVaultInfo, getVaultInfo } from "./users/vault-info";
import { getServerVersion } from "./well-known";

vi.mock("./fetch", () => ({
    popFetch: vi.fn(),
    timedFetch: vi.fn(),
    popXHR: vi.fn(),
    timedXHR: vi.fn(),
}));

const popFetchMock = vi.mocked(popFetch);
const timedFetchMock = vi.mocked(timedFetch);

const auth = fakeAuth();
const KEY = Buffer.alloc(16, 1);

const ATTESTATION_BASE = {
    generation: 1,
    rootHash: Buffer.alloc(32),
    prevRootHash: null,
    timestamp: 0,
    tag: Buffer.alloc(32),
};
const MUTATION = { expectedGeneration: 1, nodeHashes: {}, contentMACs: {}, attestation: ATTESTATION_BASE };

beforeEach(() => {
    popFetchMock.mockReset();
    timedFetchMock.mockReset();
});

function respond(status: number, body: string = "") {
    const make = () => new Response(body, { status });
    popFetchMock.mockImplementation(async () => make());
    timedFetchMock.mockImplementation(async () => make());
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const CASES: [string, () => Promise<any>][] = [
    ["getNewToken", () => getNewToken(auth)],
    ["checkItems", () => checkItems(auth, ["id"])],
    ["checkDirs", () => checkDirs(auth, ["id"])],
    ["listdir", () => listdir(auth, "id")],
    ["getSubtree", () => getSubtree(auth, "id")],
    ["getAllItems", () => getAllItems(auth)],
    ["deleteItems", () => deleteItems(auth, ["id"])],
    ["downloadFile", () => downloadFile(auth, "id")],
    ["hasPendingNames", () => hasPendingNames(auth)],
    ["getPendingNames", () => getPendingNames(auth)],
    ["fillNames", () => fillNames(auth, {})],
    ["getLatestAttestation", () => getLatestAttestation(auth)],
    ["getInclusionProof", () => getInclusionProof(auth, "id")],
    ["getVaultState", () => getVaultState(auth)],
    ["hasDirtyItems", () => hasDirtyItems(auth)],
    ["getDirtyItems", () => getDirtyItems(auth)],
    ["beginMigration", () => beginMigration(auth)],
    ["getVaultInfo", () => getVaultInfo("http://api.test", "tok", KEY)],
    ["getAuthInfo", () => getAuthInfo("http://api.test", "user")],
];

describe("API functions report a 408 as a timeout", () => {
    test.each(CASES)("%s", async (_name, call) => {
        respond(408);
        const result = await call();
        expect(result.success).toBe(false);
        expect(result.error).toMatch(/timeout/i);
    });
});

describe("API functions with request bodies report a 408 as a timeout", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const BODY_CASES: [string, () => Promise<any>][] = [
        ["checkNames", () => checkNames(auth, "parent", ["a"])],
        ["getContentMACInputs", () => getContentMACInputs(auth, ["a"])],
        ["fillMigration", () => fillMigration(auth, {})],
        ["completeMigration", () => completeMigration(auth, ATTESTATION_BASE as never)],
        ["applyMutation", () => applyMutation(auth, MUTATION as never)],
    ];

    test.each(BODY_CASES)("%s", async (_name, call) => {
        respond(408);
        const result = await call();
        expect(result.success).toBe(false);
        expect(result.error).toMatch(/timeout/i);
    });
});

describe("Other API timeout behaviour", () => {
    test("getServerVersion fails on 408", async () => {
        respond(408);
        expect(await getServerVersion("http://api.test")).toEqual({ success: false });
    });

    test("editVaultInfo is not exercised without full vault info", () => {
        expect(editVaultInfo).toBeTypeOf("function");
    });

    test("checkAPIUrl reports a timeout as unreachable", async () => {
        respond(408);
        const result = await checkAPIUrl("http://api.test");
        expect(result.reachable).toBe(false);
        expect(result.valid).toBeNull();
        expect(result.error).toMatch(/timed out/i);
    });

    test("checkAPIUrl reports a generic failure (418) as reachable but invalid", async () => {
        respond(418, "Error: something broke");
        const result = await checkAPIUrl("http://api.test");
        expect(result.reachable).toBe(true);
        expect(result.valid).toBe(false);
        expect(result.error).toContain("something broke");
    });

    test(`getContentMACInputs allows ${LARGE_OPERATION_TIMEOUT} seconds`, async () => {
        respond(408);
        await getContentMACInputs(auth, ["a"]);
        expect(popFetchMock.mock.calls[0][3]).toBe(LARGE_OPERATION_TIMEOUT);
    });

    test(`applyMutation allows ${LARGE_OPERATION_TIMEOUT} seconds`, async () => {
        respond(408);
        await applyMutation(auth, MUTATION as never);
        expect(popFetchMock.mock.calls[0][3]).toBe(LARGE_OPERATION_TIMEOUT);
    });

    test.each([
        ["deleteItems", () => deleteItems(auth, ["a"])],
        ["moveItems", () => moveItems(auth, [{ id: "id", name: "name" }], "dest")],
        ["checkNames", () => checkNames(auth, "parent", ["a"])],
    ])(`%s allows ${LARGE_OPERATION_TIMEOUT} seconds`, async (_name, call) => {
        respond(408);
        await call();
        expect(popFetchMock.mock.calls[0][3]).toBe(LARGE_OPERATION_TIMEOUT);
    });

    test("getCount applies no timeout", async () => {
        respond(408);
        await getCount(auth);
        expect(popFetchMock.mock.calls[0][3]).toBeNull();
    });
});

describe("Name-encrypting functions do not throw on a 408", () => {
    test.each([
        ["mkdir", () => mkdir(auth, "parent", "name")],
        ["moveItems", () => moveItems(auth, [{ id: "id", name: "name" }], "dest")],
        ["renameItems", () => renameItems(auth, { id: { parentID: "p", name: "n" } })],
    ])("%s", async (_name, call) => {
        respond(408);
        await expect(call()).resolves.toMatchObject({ success: false });
    });
});
