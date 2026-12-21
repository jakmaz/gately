import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { type FileNode, MAX_ITEM_NAME_LENGTH, saveToLibrary, useFileSystem } from "../src/hooks/use-file-system";

beforeEach(() => {
  useFileSystem.setState({ fileTree: [], currentFileId: null, ready: true });
});

describe("file creation", () => {
  it("trims names and initializes an empty circuit", () => {
    const error = useFileSystem.getState().createItem(null, { id: "file", name: "  Adder  ", type: "file" });
    assert.equal(error, null);
    assert.deepEqual(useFileSystem.getState().fileTree, [
      { id: "file", name: "Adder", type: "file", data: { nodes: [], edges: [] } },
    ]);
  });

  it("reveals a new item through every ancestor without changing the previous tree", () => {
    const fileTree: FileNode[] = [
      {
        id: "root",
        name: "Circuits",
        type: "directory",
        isOpen: false,
        children: [{ id: "nested", name: "Arithmetic", type: "directory", isOpen: false, children: [] }],
      },
    ];
    useFileSystem.setState({ fileTree });
    assert.equal(useFileSystem.getState().createItem("nested", { id: "file", name: "Adder", type: "file" }), null);
    const [root] = useFileSystem.getState().fileTree;
    assert.equal(root.isOpen, true);
    assert.equal(root.children?.[0].isOpen, true);
    assert.equal(root.children?.[0].children?.[0].id, "file");
    assert.equal(fileTree[0].isOpen, false);
    assert.equal(fileTree[0].children?.[0].children?.length, 0);
  });

  it("rejects empty names, paths, duplicate siblings, and missing parents without changing the tree", () => {
    const fileTree: FileNode[] = [{ id: "existing", name: "Adder", type: "file" }];
    useFileSystem.setState({ fileTree });
    for (const name of ["", "   ", ".", "..", "a/b", "a\\b", " adder "]) {
      assert.equal(typeof useFileSystem.getState().createItem(null, { id: "new", name, type: "file" }), "string");
      assert.equal(useFileSystem.getState().fileTree, fileTree);
    }
    for (const parentId of ["missing", "existing"]) {
      assert.equal(
        typeof useFileSystem.getState().createItem(parentId, { id: "new", name: "Circuit", type: "file" }),
        "string",
      );
      assert.equal(useFileSystem.getState().fileTree, fileTree);
    }
  });

  it("allows matching names in different folders and preserves supplied circuit data", () => {
    useFileSystem.setState({
      fileTree: [
        { id: "existing", name: "Adder", type: "file" },
        { id: "folder", name: "Examples", type: "directory", children: [] },
      ],
    });
    const data: NonNullable<FileNode["data"]> = {
      nodes: [{ id: "gate", position: { x: 0, y: 0 }, data: { state: false } }],
      edges: [],
    };
    assert.equal(useFileSystem.getState().createItem("folder", { id: "new", name: "Adder", type: "file", data }), null);
    assert.deepEqual(useFileSystem.getState().getFileContent("new"), data);
  });

  it("accepts the name-length boundary and rejects longer file and folder names", () => {
    for (const type of ["file", "directory"] as const) {
      const name = (type === "file" ? "F" : "D").repeat(MAX_ITEM_NAME_LENGTH);
      assert.equal(useFileSystem.getState().createItem(null, { id: type, name, type }), null);
      const before = useFileSystem.getState().fileTree;
      assert.equal(
        useFileSystem.getState().createItem(null, { id: `${type}-long`, name: `${name}x`, type }),
        `Use ${MAX_ITEM_NAME_LENGTH} characters or fewer.`,
      );
      assert.equal(useFileSystem.getState().fileTree, before);
    }
  });
});

describe("renaming", () => {
  it("keeps the item identity, trims names, and rejects sibling conflicts", () => {
    useFileSystem.setState({
      fileTree: [
        { id: "first", name: "Adder", type: "file" },
        { id: "second", name: "Decoder", type: "file" },
      ],
      currentFileId: "first",
    });
    assert.equal(useFileSystem.getState().renameItem("first", " Adder "), null);
    assert.equal(typeof useFileSystem.getState().renameItem("first", "decoder"), "string");
    assert.equal(useFileSystem.getState().renameItem("first", " Half Adder "), null);
    assert.equal(useFileSystem.getState().getCurrentFile()?.name, "Half Adder");
    assert.equal(useFileSystem.getState().currentFileId, "first");
    assert.equal(typeof useFileSystem.getState().renameItem("missing", "Circuit"), "string");
  });

  it("rejects an oversized rename without changing the existing item", () => {
    useFileSystem.setState({ fileTree: [{ id: "file", name: "Adder", type: "file" }] });
    const before = useFileSystem.getState().fileTree;
    assert.equal(
      useFileSystem.getState().renameItem("file", "x".repeat(MAX_ITEM_NAME_LENGTH + 1)),
      `Use ${MAX_ITEM_NAME_LENGTH} characters or fewer.`,
    );
    assert.equal(useFileSystem.getState().fileTree, before);
    assert.equal(useFileSystem.getState().fileTree[0].name, "Adder");
  });
});

describe("deletion", () => {
  it("removes a nested file without mutating the previous tree or changing another active file", () => {
    const fileTree: FileNode[] = [
      {
        id: "folder",
        name: "Circuits",
        type: "directory",
        children: [
          { id: "deleted", name: "Adder", type: "file" },
          { id: "active", name: "Decoder", type: "file", data: { nodes: [], edges: [] } },
        ],
      },
    ];
    useFileSystem.setState({ fileTree, currentFileId: "active" });
    useFileSystem.getState().deleteItem("deleted");
    assert.deepEqual(useFileSystem.getState().fileTree[0].children, [fileTree[0].children?.[1]]);
    assert.equal(fileTree[0].children?.length, 2);
    assert.equal(useFileSystem.getState().currentFileId, "active");
    assert.deepEqual(useFileSystem.getState().getCurrentFile()?.data, { nodes: [], edges: [] });
  });

  it("clears the active selection when deleting the current file or an ancestor folder", () => {
    for (const deletedId of ["active", "nested", "folder"]) {
      useFileSystem.setState({
        fileTree: [
          {
            id: "folder",
            name: "Circuits",
            type: "directory",
            children: [
              {
                id: "nested",
                name: "Arithmetic",
                type: "directory",
                children: [{ id: "active", name: "Adder", type: "file" }],
              },
            ],
          },
        ],
        currentFileId: "active",
      });
      useFileSystem.getState().deleteItem(deletedId);
      assert.equal(useFileSystem.getState().currentFileId, null);
      assert.equal(useFileSystem.getState().getCurrentFile(), undefined);
    }
  });
});

describe("saving to the library", () => {
  const circuit = {
    nodes: [{ id: "n", type: "toggleNode", position: { x: 0, y: 0 }, data: { label: "a", state: false } }],
    edges: [],
  };
  const library = (): FileNode[] => {
    const folder = useFileSystem.getState().fileTree.find((item) => item.name === "My Circuits");
    return folder?.children ?? [];
  };

  it("puts the circuit in My Circuits, next to the others", () => {
    useFileSystem.setState({
      fileTree: [{ id: "lib", name: "My Circuits", type: "directory", isOpen: true, children: [] }],
    });
    assert.deepEqual(saveToLibrary("half_adder", circuit), { name: "half_adder" });
    assert.deepEqual(
      library().map((item) => [item.name, item.type]),
      [["half_adder", "file"]],
    );
    assert.deepEqual(library()[0]?.data, circuit);
  });

  it("never replaces a circuit that already has the name", () => {
    useFileSystem.setState({
      fileTree: [
        {
          id: "lib",
          name: "My Circuits",
          type: "directory",
          children: [{ id: "mine", name: "Adder", type: "file", data: { nodes: [], edges: [] } }],
        },
      ],
    });
    assert.deepEqual(saveToLibrary("Adder", circuit), { name: "Adder 2" });
    assert.deepEqual(saveToLibrary("adder", circuit), { name: "adder 3" });
    assert.deepEqual(
      library().map((item) => item.name),
      ["Adder", "Adder 2", "adder 3"],
    );
    assert.deepEqual(library()[0]?.data, { nodes: [], edges: [] }, "the original is untouched");
  });

  it("falls back to the first folder, then to the top level", () => {
    useFileSystem.setState({ fileTree: [{ id: "other", name: "Experiments", type: "directory", children: [] }] });
    saveToLibrary("a", circuit);
    assert.equal(useFileSystem.getState().fileTree[0]?.children?.[0]?.name, "a");

    useFileSystem.setState({ fileTree: [] });
    saveToLibrary("b", circuit);
    assert.equal(useFileSystem.getState().fileTree[0]?.name, "b");
  });

  it("reports names that cannot be used instead of looping", () => {
    useFileSystem.setState({ fileTree: [] });
    assert.deepEqual(saveToLibrary("  ", circuit), { error: "Enter a name." });
    assert.deepEqual(saveToLibrary("a/b", circuit), { error: "Names cannot be . or .. or contain / or \\." });
  });

  it("shortens very long names to leave room for the number", () => {
    useFileSystem.setState({ fileTree: [] });
    const long = "x".repeat(MAX_ITEM_NAME_LENGTH + 20);
    const first = saveToLibrary(long, circuit);
    const second = saveToLibrary(long, circuit);
    assert.ok("name" in first && first.name.length <= MAX_ITEM_NAME_LENGTH);
    assert.ok("name" in second && second.name.length <= MAX_ITEM_NAME_LENGTH && second.name.endsWith(" 2"));
  });
});
