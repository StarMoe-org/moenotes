import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import Sidebar from "../src/components/shell/Sidebar";
import Footer from "../src/components/shell/Footer";
import ServerScope from "../src/components/shared/ServerScope";
import { useContentServerScope } from "../src/lib/servers/use-content-server";

function Source() {
  return <span>{useContentServerScope().server}</span>;
}

test("the drawer starts with a single home link and has no logo panel", () => {
  const sidebar = renderToStaticMarkup(<Sidebar locale="en-US" pathname="/" />);
  const footer = renderToStaticMarkup(<Footer locale="en-US" />);
  expect(sidebar).toMatch(/<aside [^>]+><nav /);
  expect(sidebar.match(/href="\/en\/?"/g)).toHaveLength(1);
  expect(sidebar + footer).not.toContain("moenotes-signature");
  expect(sidebar + footer).not.toContain("mn-brand");
});

test("catalogs render their content without a server toolbar", () => {
  const html = renderToStaticMarkup(
    <ServerScope locale="en-US" server="jp" servers={["tw", "jp"]}><Source /></ServerScope>,
  );
  expect(html).toBe("<span>jp</span>");
});

test("detail pages only announce a change of source when needed", () => {
  const render = (server: "jp" | "tw") => renderToStaticMarkup(
    <ServerScope locale="en-US" server={server} servers={["tw", "jp"]} entityServers={["tw"]}>
      <Source />
    </ServerScope>,
  );
  expect(render("tw")).not.toContain('role="status"');
  const html = render("jp");
  expect(html).toContain('role="status"');
  expect(html).toContain("<span>tw</span>");
  expect(html).not.toContain("<button");
});
