import { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/src/query-client";
import { attachEncryptedQueries } from "@/src/offline/query-cache";
import { currentStore, listLocal } from "@/src/offline/store";

jest.mock("@/src/offline/store", () => ({
  currentStore: jest.fn(),
  listLocal: jest.fn(),
}));

describe("encrypted query hydration", () => {
  beforeEach(() => {
    jest
      .mocked(currentStore)
      .mockReturnValue({ scope: "test" } as ReturnType<typeof currentStore>);
    jest.mocked(listLocal).mockReturnValue([
      {
        key: 'query:["projects"]',
        value: { data: [{ id: "p-stale" }], updatedAt: 1 },
      },
      {
        key: 'query:["goals"]',
        value: { data: [{ id: "g-disk" }], updatedAt: 1 },
      },
      {
        key: 'query:["credential-connections"]',
        value: { data: ["excluded"], updatedAt: 1 },
      },
    ]);
  });

  it("hydrates missing records without overwriting newer data or loading credentials", () => {
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    const networkProjects = [{ id: "p-fresh", name: "Fresh" }];
    client.setQueryData(queryKeys.projects, networkProjects);
    attachEncryptedQueries(client);
    expect(client.getQueryData(["credential-connections"])).toBeUndefined();
    expect(client.getQueryData(queryKeys.projects)).toEqual(networkProjects);
    expect(client.getQueryData(queryKeys.goals)).toEqual([{ id: "g-disk" }]);
  });

  it("aborts cleanly on an account switch", () => {
    const client = new QueryClient();
    jest
      .mocked(currentStore)
      .mockReturnValueOnce({ scope: "prior" } as ReturnType<
        typeof currentStore
      >);
    attachEncryptedQueries(client);
    expect(client.getQueryData(queryKeys.projects)).toBeUndefined();
    expect(client.getQueryData(queryKeys.goals)).toBeUndefined();
  });
});
