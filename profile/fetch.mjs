import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CONFIG_PATH = path.join(ROOT, "profile", "config.json");
const OUT_DIR = path.join(ROOT, "profile", "data");
const OUT_PATH = path.join(OUT_DIR, "github.json");

const QUERY = `
query($login: String!) {
  user(login: $login) {
    login
    name
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, orderBy: { field: UPDATED_AT, direction: DESC }) {
      totalCount
      nodes {
        name
        url
        stargazerCount
        updatedAt
        pushedAt
        primaryLanguage {
          name
          color
        }
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
            contributionLevel
          }
        }
      }
    }
  }
}
`;

function computeStreaks(days) {
  let longest = 0;
  let longestStart = null;
  let longestEnd = null;
  let run = 0;
  let runStart = null;

  for (const d of days) {
    if (d.contributionCount > 0) {
      if (run === 0) runStart = d.date;
      run += 1;
      if (run > longest) {
        longest = run;
        longestStart = runStart;
        longestEnd = d.date;
      }
    } else {
      run = 0;
      runStart = null;
    }
  }

  let current = 0;
  let currentStart = null;
  let currentEnd = null;

  // Walk backwards; if today has 0 contributions, allow streak ending yesterday
  let idx = days.length - 1;
  if (idx >= 0 && days[idx].contributionCount === 0) {
    idx -= 1;
  }
  while (idx >= 0 && days[idx].contributionCount > 0) {
    if (current === 0) currentEnd = days[idx].date;
    currentStart = days[idx].date;
    current += 1;
    idx -= 1;
  }

  return {
    current,
    currentStart,
    currentEnd,
    longest,
    longestStart,
    longestEnd,
  };
}

function levelToNumber(level) {
  switch (level) {
    case "FIRST_QUARTILE":
      return 1;
    case "SECOND_QUARTILE":
      return 2;
    case "THIRD_QUARTILE":
      return 3;
    case "FOURTH_QUARTILE":
      return 4;
    default:
      return 0;
  }
}

async function main() {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (!token) {
    console.log("No GITHUB_TOKEN found; skipping fetch. Cards will render with Sample data.");
    process.exit(0);
  }

  const config = JSON.parse(await fs.readFile(CONFIG_PATH, "utf8"));
  const username = config.username;

  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": `${username}-profile-cards`,
    },
    body: JSON.stringify({ query: QUERY, variables: { login: username } }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub GraphQL request failed (${res.status}): ${body}`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`GitHub GraphQL errors: ${JSON.stringify(json.errors)}`);
  }

  const user = json.data?.user;
  if (!user) {
    throw new Error(`GitHub user "${username}" not found.`);
  }

  const repos = user.repositories.nodes ?? [];
  const totalStars = repos.reduce((sum, r) => sum + (r.stargazerCount || 0), 0);
  const repoStars = {};
  for (const r of repos) {
    repoStars[r.name] = r.stargazerCount || 0;
  }
  const recentRepos = [...repos]
    .filter((r) => r.name !== username)
    .sort((a, b) => new Date(b.pushedAt || b.updatedAt) - new Date(a.pushedAt || a.updatedAt))
    .slice(0, 4)
    .map((r) => ({
      name: r.name,
      url: r.url,
      language: r.primaryLanguage?.name || "Code",
      pushedAt: (r.pushedAt || r.updatedAt || "").slice(0, 10),
      stars: r.stargazerCount || 0,
    }));

  const langMap = new Map();
  for (const repo of repos) {
    for (const edge of repo.languages?.edges ?? []) {
      const name = edge.node.name;
      const prev = langMap.get(name) ?? { name, color: edge.node.color || "#3B82F6", size: 0 };
      prev.size += edge.size || 0;
      langMap.set(name, prev);
    }
  }
  const totalLangBytes = [...langMap.values()].reduce((s, l) => s + l.size, 0);
  const languages = [...langMap.values()]
    .sort((a, b) => b.size - a.size)
    .slice(0, 8)
    .map((l) => ({
      name: l.name,
      color: l.color,
      size: l.size,
      percent: totalLangBytes > 0 ? (l.size / totalLangBytes) * 100 : 0,
    }));

  const cc = user.contributionsCollection;
  const rawWeeks = cc.contributionCalendar.weeks ?? [];
  const weeks = rawWeeks.map((w) =>
    w.contributionDays.map((d) => ({
      date: d.date,
      count: d.contributionCount,
      level: levelToNumber(d.contributionLevel),
    }))
  );
  const flatDays = rawWeeks.flatMap((w) => w.contributionDays);
  const streaks = computeStreaks(flatDays);

  const payload = {
    fetchedAt: new Date().toISOString(),
    username: user.login,
    isSample: false,
    stats: {
      commits: (cc.totalCommitContributions || 0) + (cc.restrictedContributionsCount || 0),
      prs: Math.max(user.pullRequests?.totalCount || 0, cc.totalPullRequestContributions || 0),
      issues: Math.max(user.issues?.totalCount || 0, cc.totalIssueContributions || 0),
      stars: totalStars,
      repos: user.repositories.totalCount || 0,
      followers: user.followers?.totalCount || 0,
    },
    languages,
    repoStars,
    recentRepos,
    calendar: {
      totalContributions: cc.contributionCalendar.totalContributions || 0,
      weeks,
      streaks,
    },
  };

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(OUT_PATH, JSON.stringify(payload, null, 2) + "\n", "utf8");
  console.log(
    `Fetched GitHub data for @${username}: ${payload.calendar.totalContributions} contributions, ${payload.stats.repos} repos, ${payload.stats.stars} stars.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
