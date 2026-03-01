// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2024 TocharianOU Contributors
import { EC2Client } from '@aws-sdk/client-ec2';
import { CloudWatchLogsClient } from '@aws-sdk/client-cloudwatch-logs';
import { NetworkConfig } from '../types.js';

const DEFAULT_REGION = 'us-east-1';
const DEFAULT_TIMEOUT = 30000;

/**
 * Builds shared AWS client config (credentials + region + timeout).
 *
 * Credential resolution order (highest priority first):
 *   1. Explicit values from config (accessKeyId / secretAccessKey / sessionToken)
 *   2. Standard AWS environment variables
 *   3. AWS credential file / instance profile (SDK default chain)
 */
function buildClientConfig(config: NetworkConfig, regionOverride?: string) {
  const resolvedRegion =
    regionOverride ??
    config.region ??
    process.env.AWS_DEFAULT_REGION ??
    DEFAULT_REGION;

  const requestTimeout = config.timeout ?? DEFAULT_TIMEOUT;

  const clientConfig: Record<string, unknown> = {
    region: resolvedRegion,
    requestHandler: { requestTimeout } as Record<string, unknown>,
  };

  const accessKeyId = config.accessKeyId ?? process.env.AWS_ACCESS_KEY_ID;
  const secretAccessKey = config.secretAccessKey ?? process.env.AWS_SECRET_ACCESS_KEY;

  if (accessKeyId && secretAccessKey) {
    const sessionToken = config.sessionToken ?? process.env.AWS_SESSION_TOKEN;
    clientConfig['credentials'] = {
      accessKeyId,
      secretAccessKey,
      ...(sessionToken ? { sessionToken } : {}),
    };
  }

  return clientConfig;
}

export function createEC2Client(config: NetworkConfig, region?: string): EC2Client {
  return new EC2Client(buildClientConfig(config, region));
}

export function createLogsClient(config: NetworkConfig, region?: string): CloudWatchLogsClient {
  return new CloudWatchLogsClient(buildClientConfig(config, region));
}
