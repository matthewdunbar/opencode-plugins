import type { Plugin, PluginInput } from "@opencode-ai/plugin";
import { tool } from "@opencode-ai/plugin";

const DEFAULT_REGION = "us-east-1";

type AwsDefaults = {
  profile?: string;
  region?: string;
};

let defaults: AwsDefaults = {};

function parseTimeToMs(input: string, fallback: number): number {
  const value = input.trim().toLowerCase();

  if (!value) {
    return fallback;
  }

  if (value === "now") {
    return Date.now();
  }

  if (/^\d{13}$/.test(value)) {
    return Number(value);
  }

  const absolute = Date.parse(input);
  if (!Number.isNaN(absolute)) {
    return absolute;
  }

  const relative = value.match(/^(\d+)\s*(m|min|minute|minutes|h|hr|hour|hours|d|day|days)\s*(ago)?$/);
  if (!relative) {
    throw new Error(`Invalid time format: ${input}`);
  }

  const amount = Number(relative[1]);
  const unit = relative[2];
  const msPerUnit = unit.startsWith("m")
    ? 60_000
    : unit.startsWith("h")
      ? 3_600_000
      : 86_400_000;

  return Date.now() - amount * msPerUnit;
}

function resolveProfile(requested?: string): string | undefined {
  return requested ?? process.env.AWS_READONLY_PROFILE ?? defaults.profile ?? process.env.AWS_PROFILE;
}

function resolveRegion(requested?: string): string {
  return requested ?? defaults.region ?? process.env.AWS_REGION ?? DEFAULT_REGION;
}

function getAwsEnv(profile: string | undefined, region: string): Record<string, string> {
  const env: Record<string, string> = { AWS_REGION: region };
  if (profile) {
    env.AWS_PROFILE = profile;
  }
  return env;
}

async function ensureAwsAuth(
  $: PluginInput["$"],
  profile: string | undefined,
  region: string,
  autoLogin: boolean,
): Promise<void> {
  const env = getAwsEnv(profile, region);
  const identityCheck = await $`aws sts get-caller-identity --region ${region}`
    .env(env)
    .quiet()
    .nothrow();

  if (identityCheck.exitCode === 0) {
    return;
  }

  if (!autoLogin || !profile) {
    const err = identityCheck.stderr.toString("utf8").trim();
    throw new Error(
      `AWS credentials are not valid. Set AWS_READONLY_PROFILE or pass profile. ${err}`,
    );
  }

  await $`aws sso login --profile ${profile}`.env(env).quiet();

  const retry = await $`aws sts get-caller-identity --region ${region}`
    .env(env)
    .quiet()
    .nothrow();

  if (retry.exitCode !== 0) {
    const err = retry.stderr.toString("utf8").trim();
    throw new Error(`AWS login completed but credentials are still invalid. ${err}`);
  }
}

export const AwsPlugin: Plugin = async ({ client, project, $, directory }) => {
  await client.app.log({
    body: {
      service: "opencode-aws",
      level: "info",
      message: "Plugin loaded",
      extra: { directory, project },
    },
  });

  return {
    config: async (config: unknown) => {
      const bedrock = (config as Record<string, any>)?.provider?.["amazon-bedrock"]?.options;
      defaults = {
        profile: bedrock?.profile,
        region: bedrock?.region,
      };
    },
    tool: {
      aws: tool({
        description: "Run an AWS CLI command using configured profile/region",
        args: {
          command: tool.schema.string(),
          profile: tool.schema.string().optional(),
          region: tool.schema.string().optional(),
          autoLogin: tool.schema.boolean().optional(),
        },
        async execute(args, context) {
          const profile = resolveProfile(args.profile);
          const region = resolveRegion(args.region);
          const autoLogin = args.autoLogin ?? true;
          const env = getAwsEnv(profile, region);

          await ensureAwsAuth($, profile, region, autoLogin);
          context.metadata({ title: "AWS CLI" });

          const result = await $`aws ${{ raw: args.command }}`.env(env).quiet();
          const text = result.text().trim();
          return text || "Command completed with no output.";
        },
      }),
      "aws-whoami": tool({
        description: "Get current AWS identity",
        args: {
          profile: tool.schema.string().optional(),
          region: tool.schema.string().optional(),
          autoLogin: tool.schema.boolean().optional(),
        },
        async execute(args, context) {
          const profile = resolveProfile(args.profile);
          const region = resolveRegion(args.region);
          const autoLogin = args.autoLogin ?? true;
          const env = getAwsEnv(profile, region);

          await ensureAwsAuth($, profile, region, autoLogin);
          context.metadata({ title: "AWS Whoami" });

          const result = await $`aws sts get-caller-identity --region ${region}`.env(env).quiet();
          return result.text().trim();
        },
      }),
      "aws-lambda-logs": tool({
        description: "Fetch CloudWatch logs for a Lambda function",
        args: {
          functionName: tool.schema.string(),
          startTime: tool.schema.string().optional(),
          endTime: tool.schema.string().optional(),
          filterPattern: tool.schema.string().optional(),
          limit: tool.schema.number().int().positive().optional(),
          profile: tool.schema.string().optional(),
          region: tool.schema.string().optional(),
          autoLogin: tool.schema.boolean().optional(),
        },
        async execute(args, context) {
          const profile = resolveProfile(args.profile);
          const region = resolveRegion(args.region);
          const autoLogin = args.autoLogin ?? true;
          const env = getAwsEnv(profile, region);

          await ensureAwsAuth($, profile, region, autoLogin);

          const now = Date.now();
          const endMs = parseTimeToMs(args.endTime ?? "now", now);
          const startMs = parseTimeToMs(args.startTime ?? "1h ago", now - 3_600_000);
          if (startMs > endMs) {
            throw new Error("startTime must be earlier than endTime");
          }

          const limit = args.limit ?? 100;
          const group = `/aws/lambda/${args.functionName}`;

          context.metadata({
            title: `Lambda Logs: ${args.functionName}`,
            metadata: { functionName: args.functionName, region, startMs, endMs, limit },
          });

          const result = args.filterPattern
            ? await $`aws logs filter-log-events --log-group-name ${group} --start-time ${String(startMs)} --end-time ${String(endMs)} --limit ${String(limit)} --filter-pattern ${args.filterPattern} --output json`
                .env(env)
                .quiet()
            : await $`aws logs filter-log-events --log-group-name ${group} --start-time ${String(startMs)} --end-time ${String(endMs)} --limit ${String(limit)} --output json`
                .env(env)
                .quiet();
          const text = result.text().trim();
          return text || JSON.stringify({ events: [] });
        },
      }),
    },
  };
};

export default AwsPlugin;
