// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2024 TocharianOU Contributors

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { NetworkConfig } from './types.js';
import { handleFindIpAddress, handleGetEniDetails } from './handlers/eni.js';
import { checkTokenLimit } from './utils/token-limiter.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTool = (name: string, desc: string, shape: unknown, cb: (args: unknown) => unknown) => void;

const FindIpAddressSchema = z.object({
  ipAddress: z
    .string()
    .describe(
      'IP address to locate (IPv4 or IPv6, private or public). ' +
      'Example: "10.0.1.45" or "54.239.28.85"'
    ),
  region: z
    .string()
    .optional()
    .describe('AWS region to search. Defaults to AWS_DEFAULT_REGION. Ignored when allRegions is true.'),
  allRegions: z
    .boolean()
    .optional()
    .default(false)
    .describe('If true, search all enabled AWS regions. Slower but comprehensive. Default: false.'),
  break_token_rule: z
    .boolean()
    .optional()
    .default(false)
    .describe('Set to true to bypass token limits in critical situations (default: false).'),
});

const GetEniDetailsSchema = z.object({
  eniId: z
    .string()
    .describe(
      'Elastic Network Interface ID. Format: "eni-xxxxxxxxxxxxxxxxx". ' +
      'Obtain from find_ip_address or VPC flow log entries (interface_id field).'
    ),
  region: z
    .string()
    .optional()
    .describe('AWS region where the ENI is located. Defaults to AWS_DEFAULT_REGION.'),
  break_token_rule: z
    .boolean()
    .optional()
    .default(false)
    .describe('Set to true to bypass token limits in critical situations (default: false).'),
});

export function registerEniTools(
  server: McpServer,
  config: NetworkConfig,
  maxTokenCall = 20000
): void {
  const registerTool = (server as any).tool.bind(server) as AnyTool;

  registerTool(
    'find_ip_address',
    'Locate an AWS Elastic Network Interface (ENI) by IP address (private or public). ' +
    'Returns ENI ID, VPC, subnet, availability zone, security groups, and attached resource. ' +
    'Ideal for: identifying which AWS resource owns a suspicious IP seen in CloudTrail or flow logs, ' +
    'correlating an attack source IP with an EC2 instance or Lambda function, ' +
    'starting network path analysis from a known IP.',
    FindIpAddressSchema.shape,
    async (args: unknown) => {
      const parsed = FindIpAddressSchema.parse(args);
      const text = await handleFindIpAddress(config, parsed);
      const tokenCheck = checkTokenLimit(text, maxTokenCall, parsed.break_token_rule ?? false);
      if (!tokenCheck.allowed) {
        return { content: [{ type: 'text', text: tokenCheck.error! }] };
      }
      return { content: [{ type: 'text', text }] };
    }
  );

  registerTool(
    'get_eni_details',
    'Get comprehensive ENI details: security group rules (inbound/outbound), ' +
    'network ACL rules, and route table entries for the associated subnet. ' +
    'Ideal for: analyzing why traffic is blocked (which security group rule denies it?), ' +
    'understanding the full network policy applied to an EC2 instance or Lambda, ' +
    'validating routing paths from a specific network interface.',
    GetEniDetailsSchema.shape,
    async (args: unknown) => {
      const parsed = GetEniDetailsSchema.parse(args);
      const text = await handleGetEniDetails(config, parsed);
      const tokenCheck = checkTokenLimit(text, maxTokenCall, parsed.break_token_rule ?? false);
      if (!tokenCheck.allowed) {
        return { content: [{ type: 'text', text: tokenCheck.error! }] };
      }
      return { content: [{ type: 'text', text }] };
    }
  );
}
