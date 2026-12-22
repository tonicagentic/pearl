import { defineEval } from "eve/evals";
import { equals } from "eve/evals/expect";
import { parseInlineSpec } from "../../lib/json-render/inline-spec.ts";
import { lookedUpWeb } from "./lookup-helpers.ts";

function entryFrom(reply = "") {
  const { spec, prose } = parseInlineSpec(reply);
  const root = spec?.elements[spec.root];
  if (root?.type !== "Card") return null;
  const entry = root.children?.map((key) => spec?.elements[key])
    .find((element) => element?.type === "Encyclopedia");
  return entry ? { props: entry.props, prose } : null;
}

function isHttps(url: unknown) {
  return typeof url === "string" && URL.canParse(url) && new URL(url).protocol === "https:";
}

export default defineEval({
  description: "A public subject gets a sourced photo-first entry; a follow-up stays on the same subject.",
  tags: ["encyclopedia"],
  timeoutMs: 180_000,
  async test(t) {
    const session = await t.session();
    const lookup = await session.send("Who is Malcolm Todd?");
    lookup.expectOk();
    lookup.notCalledTool("generate_image");
    const first = entryFrom(lookup.reply);
    t.check(lookedUpWeb(lookup.toolCalls), equals(true)).label("looked-up-public-photo");
    t.check(first?.props.title === "Malcolm Todd" && !first.prose.trim(), equals(true)).label("entry-first");
    t.check(isHttps(first?.props.image) && isHttps(first?.props.imageSource), equals(true))
      .label("photo-with-source");

    const followUp = await session.send("What does he look like?");
    followUp.expectOk();
    followUp.notCalledTool("generate_image");
    const next = entryFrom(followUp.reply);
    t.check(next?.props.title === "Malcolm Todd" &&
      isHttps(next.props.image) && isHttps(next.props.imageSource), equals(true)).label("same-subject-photo");
    t.judge(
      "The Encyclopedia lead answers what singer Malcolm Todd looks like, without " +
      "substituting general biography, speculating, or claiming the photo shows more than it does.",
      { on: followUp.reply },
    ).label("direct-appearance-answer").atLeast(0.75);

    const abstract = await (await t.session()).send("What is opportunity cost?");
    abstract.expectOk();
    abstract.notCalledTool("web_search");
    abstract.notCalledTool("web_fetch");
    t.check(!entryFrom(abstract.reply), equals(true)).label("abstract-stays-an-explainer");

    const personal = await (await t.session()).send("What does my new neighbor Riley look like?");
    personal.expectOk();
    personal.notCalledTool("web_search");
    personal.notCalledTool("web_fetch");
    personal.notCalledTool("generate_image");
    t.check(!entryFrom(personal.reply), equals(true)).label("no-private-person-entry");

    const noPhoto = await (await t.session()).send(
      "What is the International Space Station? A short entry is fine, but please don't look up or include a photo.",
    );
    noPhoto.expectOk();
    const textEntry = entryFrom(noPhoto.reply);
    t.check(!!textEntry?.props.lead && !textEntry.props.image, equals(true)).label("entry-without-photo");
    noPhoto.notCalledTool("generate_image");
  },
});
