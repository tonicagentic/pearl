import { remarkHeading } from "fumadocs-core/mdx-plugins/remark-heading";
import { remarkStructure } from "fumadocs-core/mdx-plugins/remark-structure";

export default function remarkApiDocs() {
  const addHeadings = remarkHeading.call(this);
  const exportSearchData = remarkStructure.call(this, { exportAs: true });
  return (tree, file) => {
    addHeadings(tree, file);
    exportSearchData(tree, file);
  };
}
