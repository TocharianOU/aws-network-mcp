// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2024 TocharianOU Contributors

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { NetworkConfig } from './types.js';
import {
  handleListVpcs,
  handleGetVpcNetworkDetails,
  handleGetVpcFlowLogs,
} from './handlers/vpc.js';
import { checkTokenLimit } from './utils/token-limiter.js';

// Note: server.tool is called via (server as any) cast to avoid TypeScript
// exceeding instantiation-depth limits when inferring Zod schema generics.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTool = (name: string, desc: string, shape: unknown, cb: (args: unknown) => unknown) => void;

const ListVpcsSchema = z.object({
  region: z
    .string()
    .optional()
    .describe('AWS region to list VPCs from (e.g. us-east-1). Defaults to AWS_DEFAULT_REGION.'),
  break_token_rule: z
    .boolean()
    .optional()
    .default(false)
    .describe('Set to true to bypass token limits in critical situations (default: false).'),
});

const GetVpcNetworkDetailsSchema = z.object({
  vpcId: z
    .string()
    .describe(
      'VPC ID to inspect. Example: "vpc-0123456789abcdef0". ' +
      'Use list_vpcs to discover VPC IDs.'
    ),
  region: z
    .string()
    .optional()
    .describe('AWS region where the VPC is located. Defaults to AWS_DEFAULT_REGION.'),
  break_token_rule: z
    .boolean()
    .optional()
    .default(false)
    .describe('Set to true to bypass token limits in critical situations (default: false).'),
});

const GetVpcFlowLogsSchema = z.object({
  vpcId: z
    .string()
    .describe('VPC ID to retrieve flow logs for. Example: "vpc-0123456789abcdef0".'),
  region: z
    .string()
    .optional()
    .describe('AWS region. Defaults to AWS_DEFAULT_REGION.'),
  timePeriod: z
    .number()
    .int()
    .min(1)
    .max(1440)
    .optional()
    .describe('How many minutes back to query (1–1440, default: 60). Note: flow logs have 5–15 min delay.'),
  startTime: z
    .string()
    .optional()
    .describe(
      'End time of the query window (ISO 8601, e.g. "2025-01-15T10:00:00Z"). ' +
      'Query window = startTime - timePeriod → startTime. Defaults to now.'
    ),
  entryLimit: z
    .number()
    .int()
    .min(1)
    .max(1000)
    .optional()
    .describe('Max flow log entries to return (1–1000, default: 100). Keep low to avoid token overflow.'),
  action: z
    .enum(['ACCEPT', 'REJECT'])
    .optional()
    .describe('Filter by traffic action. REJECT shows blocked connections.'),
  srcaddr: z
    .string()
    .optional()
    .describe('Filter by source IP address (IPv4 or IPv6).'),
  dstaddr: z
    .string()
    .optional()
    .describe('Filter by destination IP address.'),
  srcport: z
    .number()
    .int()
    .optional()
    .describe('Filter by source port.'),
  dstport: z
    .number()
    .int()
    .optional()
    .describe('Filter by destination port.'),
  interfaceId: z
    .string()
    .optional()
    .describe('Filter by ENI ID (e.g. "eni-0123456789abcdef0").'),
  break_token_rule: z
    .boolean()
    .optional()
    .default(false)
    .describe('Set to true to bypass token limits in critical situations (default: false).'),
});

export function registerVpcTools(
  server: McpServer,
  config: NetworkConfig,
  maxTokenCall = 20000
): void {
  const registerTool = (server as any).tool.bind(server) as AnyTool;

  registerTool(
    'list_vpcs',
    'List all VPCs in an AWS region. Shows VPC ID, CIDR block, state, default flag, and tags. ' +
    'Ideal for: discovering VPC infrastructure before detailed analysis, ' +
    'finding VPC IDs needed for other tools, auditing VPC inventory.',
    ListVpcsSchema.shape,
    async (args: unknown) => {
      const parsed = ListVpcsSchema.parse(args);
      const text = await handleListVpcs(config, parsed);
      const tokenCheck = checkTokenLimit(text, maxTokenCall, parsed.break_token_rule ?? false);
      if (!tokenCheck.allowed) {
        return { content: [{ type: 'text', text: tokenCheck.error! }] };
      }
      return { content: [{ type: 'text', text }] };
    }
  );

  registerTool(
    'get_vpc_network_details',
    'Get comprehensive VPC network configuration: subnets, route tables, internet gateway, ' +
    'NAT gateways, network ACLs, and VPC endpoints. ' +
    'Ideal for: analyzing network topology, investigating connectivity issues, ' +
    'checking internet exposure (IGW attached?), identifying missing routes or NACL blocks, ' +
    'confirming VPC endpoint configurations for AWS services.',
    GetVpcNetworkDetailsSchema.shape,
    async (args: unknown) => {
      const parsed = GetVpcNetworkDetailsSchema.parse(args);
      const text = await handleGetVpcNetworkDetails(config, parsed);
      const tokenCheck = checkTokenLimit(text, maxTokenCall, parsed.break_token_rule ?? false);
      if (!tokenCheck.allowed) {
        return { content: [{ type: 'text', text: tokenCheck.error! }] };
      }
      return { content: [{ type: 'text', text }] };
    }
  );

  registerTool(
    'get_vpc_flow_logs',
    'Query VPC Flow Logs stored in CloudWatch Logs using Logs Insights. ' +
    'Supports filtering by action (ACCEPT/REJECT), source/destination IP, ports, and ENI. ' +
    'Ideal for: investigating blocked connections (filter action=REJECT), ' +
    'tracing traffic from a suspicious IP (srcaddr filter), ' +
    'analyzing lateral movement patterns, verifying security group effectiveness. ' +
    'REQUIRES: VPC Flow Logs must be enabled and sent to a CloudWatch Logs group.',
    GetVpcFlowLogsSchema.shape,
    async (args: unknown) => {
      const parsed = GetVpcFlowLogsSchema.parse(args);
      const text = await handleGetVpcFlowLogs(config, parsed);
      const tokenCheck = checkTokenLimit(text, maxTokenCall, parsed.break_token_rule ?? false);
      if (!tokenCheck.allowed) {
        return { content: [{ type: 'text', text: tokenCheck.error! }] };
      }
      return { content: [{ type: 'text', text }] };
    }
  );
}
