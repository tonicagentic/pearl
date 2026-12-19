import { render, screen } from "@testing-library/react-native";
import { Text, View } from "react-native";

jest.mock("uniwind", () => ({
  withUniwind: (component: unknown) => component,
  useUniwind: () => ({ theme: "light" }),
  useCSSVariable: (name: string | readonly string[]) => {
    if (Array.isArray(name)) {
      return name.map(() => "#888888");
    }
    return "#888888";
  },
}));

jest.mock("@/components/assistant-ui/elements/quote-selection", () => ({
  useQuoteSelection: () => null,
}));

jest.mock("@/src/chat-context", () => ({
  useActiveChat: () => ({ activeChatId: null }),
}));

jest.mock("@assistant-ui/react-native", () => ({
  useAuiState: (select: (state: { message: { id: string } }) => unknown) =>
    select({ message: { id: "msg-test" } }),
}));

jest.mock("react-native-marked", () => {
  const React = require("react");
  const { ScrollView, Text, View } = require("react-native");

  class MockRenderer {
    keyIndex = 0;
    getKey() {
      return `mock-${this.keyIndex++}`;
    }
    text(text: string) {
      return <Text key={this.getKey()}>{text}</Text>;
    }
    codespan(text: string) {
      return <Text key={this.getKey()}>{text}</Text>;
    }
    code(text: string) {
      return (
        <ScrollView key={this.getKey()} horizontal>
          <Text>{text}</Text>
        </ScrollView>
      );
    }
    image(_uri: string, alt?: string) {
      return <Text key={this.getKey()}>{`[${alt ?? "image"}]`}</Text>;
    }
    linkImage(_href: string, _imageUrl: string, alt?: string) {
      return <Text key={this.getKey()}>{`[${alt ?? "image"}]`}</Text>;
    }
    table() {
      return (
        <ScrollView key={this.getKey()} horizontal>
          <View>
            <Text>Name</Text>
            <Text>Role</Text>
          </View>
        </ScrollView>
      );
    }
    link(children: string) {
      return <Text key={this.getKey()}>{children}</Text>;
    }
  }

  return {
    MarkedTokenizer: class MarkedTokenizer {},
    Renderer: MockRenderer,
    useMarkdown: (source: string, options?: { renderer?: MockRenderer }) => {
      const renderer = options?.renderer ?? new MockRenderer();
      if (/```mermaid[\s\S]*```/m.test(source)) {
        const match = source.match(/```mermaid\s*([\s\S]*?)```/m);
        return [renderer.code(match?.[1]?.trim() ?? "", "mermaid")];
      }
      if (/^\|.+\|\s*$/m.test(source) && /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/m.test(source)) {
        return [renderer.table([], [])];
      }
      const image = source.match(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/);
      if (image) {
        return [renderer.image(image[2], image[1])];
      }
      return [renderer.text(source)];
    },
  };
});

jest.mock("@/components/assistant-ui/elements/citation", () => {
  const { Text } = require("react-native");
  return {
    CitationChip: ({ index }: { readonly index: string }) => (
      <Text>{`[${index}]`}</Text>
    ),
    isCitationLabel: () => false,
    linkChildrenToText: (children: unknown) =>
      typeof children === "string" ? children : "",
  };
});

jest.mock("@/components/assistant-ui/elements/file-preview-card", () => {
  const { View } = require("react-native");
  return {
    FilePreviewCard: ({ path }: { readonly path: string }) => (
      <View testID={`file-preview:${path}`} />
    ),
  };
});

jest.mock("@/components/assistant-ui/elements/workspace-svg-preview", () => {
  const { View } = require("react-native");
  return {
    WorkspaceSvgPreview: ({ path }: { readonly path: string }) => (
      <View testID={`svg-preview:${path}`} />
    ),
    isWorkspaceSvgPath: () => false,
  };
});

jest.mock("@/components/assistant-ui/elements/mermaid-preview", () => {
  const { Text, View } = require("react-native");
  return {
    MermaidPreview: ({ code }: { readonly code: string }) => (
      <View testID="mermaid-preview">
        <Text>{code}</Text>
      </View>
    ),
  };
});

const { MarkdownText } = require("@/components/assistant-ui/elements/markdown-text");

describe("MarkdownText (mobile)", () => {
  it("renders GFM tables as block views (not flattened pipe text)", async () => {
    const text = [
      "| Name | Role |",
      "| --- | --- |",
      "| Ada | Lead |",
      "| Sam | QA |",
    ].join("\n");
    await render(<MarkdownText text={text} status={{ type: "complete" }} />);

    expect(screen.queryByText("Name | Role")).toBeNull();
    expect(screen.getByText("Name")).toBeTruthy();
    expect(screen.getByText("Role")).toBeTruthy();
  });

  it("routes mermaid fences to MermaidPreview", async () => {
    const text = "```mermaid\nflowchart TD\nA-->B\n```";
    await render(<MarkdownText text={text} status={{ type: "complete" }} />);

    expect(screen.getByTestId("mermaid-preview")).toBeTruthy();
  });

  it("renders https markdown images instead of fallback [label] text", async () => {
    const text = "![hero](https://example.com/hero.png)";
    await render(<MarkdownText text={text} status={{ type: "complete" }} />);

    expect(screen.queryByText("[hero]")).toBeNull();
  });
});
