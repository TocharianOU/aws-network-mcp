// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2024 TocharianOU Contributors

import {
  DescribeVpcsCommand,
  DescribeRouteTablesCommand,
  DescribeSubnetsCommand,
  DescribeVpcEndpointsCommand,
  DescribeInternetGatewaysCommand,
  DescribeNetworkAclsCommand,
  DescribeNatGatewaysCommand,
  DescribeFlowLogsCommand,
} from '@aws-sdk/client-ec2';
import {
  StartQueryCommand,
  GetQueryResultsCommand,
} from '@aws-sdk/client-cloudwatch-logs';
import { NetworkConfig } from '../types.js';
import { createEC2Client, createLogsClient } from '../utils/api.js';
import { getNameTag, tagsToRecord } from '../types/network.js';

// ─────────────────────────────────────────────
// list_vpcs
// ─────────────────────────────────────────────

export interface ListVpcsArgs {
  region?: string;
}

export async function handleListVpcs(config: NetworkConfig, args: ListVpcsArgs): Promise<string> {
  const region = args.region ?? config.region ?? process.env.AWS_DEFAULT_REGION ?? 'us-east-1';
  const client = createEC2Client(config, region);

  const response = await client.send(new DescribeVpcsCommand({}));
  const vpcs = response.Vpcs ?? [];

  const lines: string[] = [];
  lines.push(`VPCs (region: ${region})`);
  lines.push(`Found: ${vpcs.length} VPC(s)`);
  lines.push('');

  if (vpcs.length === 0) {
    lines.push('No VPCs found.');
  } else {
    vpcs.forEach((vpc) => {
      const name = getNameTag(vpc.Tags);
      const tags = tagsToRecord(vpc.Tags);
      lines.push(`• ${vpc.VpcId}${name ? `  [${name}]` : ''}`);
      lines.push(`  CIDR:    ${vpc.CidrBlock}`);
      lines.push(`  State:   ${vpc.State}${vpc.IsDefault ? '  (default VPC)' : ''}`);
      const extraCidrs = vpc.CidrBlockAssociationSet
        ?.filter((a) => a.CidrBlock !== vpc.CidrBlock)
        .map((a) => a.CidrBlock)
        .join(', ');
      if (extraCidrs) lines.push(`  Extra CIDRs: ${extraCidrs}`);
      const tagStr = Object.entries(tags)
        .filter(([k]) => k !== 'Name')
        .map(([k, v]) => `${k}=${v}`)
        .join(', ');
      if (tagStr) lines.push(`  Tags: ${tagStr}`);
    });
  }

  return lines.join('\n');
}

// ─────────────────────────────────────────────
// get_vpc_network_details
// ─────────────────────────────────────────────

export interface GetVpcNetworkDetailsArgs {
  vpcId: string;
  region?: string;
}

export async function handleGetVpcNetworkDetails(
  config: NetworkConfig,
  args: GetVpcNetworkDetailsArgs
): Promise<string> {
  const region = args.region ?? config.region ?? process.env.AWS_DEFAULT_REGION ?? 'us-east-1';
  const client = createEC2Client(config, region);
  const vpcId = args.vpcId;

  const [vpcResp, rtResp, subnetResp, endpointResp, igwResp, aclResp, natResp] =
    await Promise.all([
      client.send(new DescribeVpcsCommand({ VpcIds: [vpcId] })),
      client.send(new DescribeRouteTablesCommand({ Filters: [{ Name: 'vpc-id', Values: [vpcId] }] })),
      client.send(new DescribeSubnetsCommand({ Filters: [{ Name: 'vpc-id', Values: [vpcId] }] })),
      client.send(new DescribeVpcEndpointsCommand({ Filters: [{ Name: 'vpc-id', Values: [vpcId] }] })),
      client.send(new DescribeInternetGatewaysCommand({ Filters: [{ Name: 'attachment.vpc-id', Values: [vpcId] }] })),
      client.send(new DescribeNetworkAclsCommand({ Filters: [{ Name: 'vpc-id', Values: [vpcId] }] })),
      client.send(new DescribeNatGatewaysCommand({ Filter: [{ Name: 'vpc-id', Values: [vpcId] }] })),
    ]);

  const vpc = vpcResp.Vpcs?.[0];
  if (!vpc) throw new Error(`VPC not found: ${vpcId}`);

  const lines: string[] = [];
  lines.push(`VPC Network Details: ${vpcId}`);
  lines.push(`Region: ${region}`);
  lines.push(`CIDR: ${vpc.CidrBlock}  State: ${vpc.State}${vpc.IsDefault ? '  (default)' : ''}`);
  const vpcName = getNameTag(vpc.Tags);
  if (vpcName) lines.push(`Name: ${vpcName}`);
  lines.push('');

  // Internet Gateways
  const igws = igwResp.InternetGateways ?? [];
  lines.push(`Internet Gateways (${igws.length}):`);
  if (igws.length === 0) lines.push('  (none) – no public internet access');
  else igws.forEach((igw) => lines.push(`  • ${igw.InternetGatewayId}  State: ${igw.Attachments?.[0]?.State ?? 'unknown'}`));
  lines.push('');

  // NAT Gateways
  const nats = natResp.NatGateways ?? [];
  lines.push(`NAT Gateways (${nats.length}):`);
  if (nats.length === 0) lines.push('  (none)');
  else nats.forEach((nat) => lines.push(`  • ${nat.NatGatewayId}  Subnet: ${nat.SubnetId}  State: ${nat.State}`));
  lines.push('');

  // Subnets
  const subnets = subnetResp.Subnets ?? [];
  lines.push(`Subnets (${subnets.length}):`);
  subnets.forEach((s) => {
    const name = getNameTag(s.Tags);
    lines.push(`  • ${s.SubnetId}${name ? `  [${name}]` : ''}  CIDR: ${s.CidrBlock}  AZ: ${s.AvailabilityZone}  AvailIPs: ${s.AvailableIpAddressCount}`);
  });
  lines.push('');

  // Route Tables
  const rts = rtResp.RouteTables ?? [];
  lines.push(`Route Tables (${rts.length}):`);
  rts.forEach((rt) => {
    const name = getNameTag(rt.Tags);
    const assocSubnets = rt.Associations?.filter((a) => a.SubnetId).map((a) => a.SubnetId).join(', ');
    const isMain = rt.Associations?.some((a) => a.Main);
    lines.push(`  • ${rt.RouteTableId}${name ? `  [${name}]` : ''}${isMain ? '  (main)' : ''}${assocSubnets ? `  Subnets: ${assocSubnets}` : ''}`);
    rt.Routes?.forEach((r) => {
      const dst = r.DestinationCidrBlock ?? r.DestinationPrefixListId ?? r.DestinationIpv6CidrBlock ?? '?';
      const target = r.GatewayId ?? r.NatGatewayId ?? r.InstanceId ?? r.TransitGatewayId ?? r.VpcPeeringConnectionId ?? '?';
      lines.push(`    → ${dst}  via ${target}  [${r.State}]`);
    });
  });
  lines.push('');

  // Network ACLs
  const acls = aclResp.NetworkAcls ?? [];
  lines.push(`Network ACLs (${acls.length}):`);
  acls.forEach((acl) => {
    const assocSubnets = acl.Associations?.map((a) => a.SubnetId).join(', ');
    lines.push(`  • ${acl.NetworkAclId}${acl.IsDefault ? '  (default)' : ''}${assocSubnets ? `  Subnets: ${assocSubnets}` : ''}`);
    const inbound = acl.Entries?.filter((e) => !e.Egress).sort((a, b) => (a.RuleNumber ?? 0) - (b.RuleNumber ?? 0)) ?? [];
    const outbound = acl.Entries?.filter((e) => e.Egress).sort((a, b) => (a.RuleNumber ?? 0) - (b.RuleNumber ?? 0)) ?? [];
    lines.push(`    Inbound (${inbound.length} rules):`);
    inbound.slice(0, 5).forEach((e) => {
      const portRange = e.PortRange ? `:${e.PortRange.From}-${e.PortRange.To}` : '';
      lines.push(`      [${e.RuleNumber}] ${e.RuleAction?.toUpperCase()}  ${e.CidrBlock ?? e.Ipv6CidrBlock ?? '*'}${portRange}`);
    });
    if (inbound.length > 5) lines.push(`      ... and ${inbound.length - 5} more`);
    lines.push(`    Outbound (${outbound.length} rules):`);
    outbound.slice(0, 5).forEach((e) => {
      const portRange = e.PortRange ? `:${e.PortRange.From}-${e.PortRange.To}` : '';
      lines.push(`      [${e.RuleNumber}] ${e.RuleAction?.toUpperCase()}  ${e.CidrBlock ?? e.Ipv6CidrBlock ?? '*'}${portRange}`);
    });
    if (outbound.length > 5) lines.push(`      ... and ${outbound.length - 5} more`);
  });
  lines.push('');

  // VPC Endpoints
  const endpoints = endpointResp.VpcEndpoints ?? [];
  lines.push(`VPC Endpoints (${endpoints.length}):`);
  if (endpoints.length === 0) lines.push('  (none)');
  else endpoints.forEach((ep) => lines.push(`  • ${ep.VpcEndpointId}  Service: ${ep.ServiceName}  Type: ${ep.VpcEndpointType}  State: ${ep.State}`));

  return lines.join('\n');
}

// ─────────────────────────────────────────────
// get_vpc_flow_logs
// ─────────────────────────────────────────────

export interface GetVpcFlowLogsArgs {
  vpcId: string;
  region?: string;
  timePeriod?: number;
  startTime?: string;
  entryLimit?: number;
  action?: 'ACCEPT' | 'REJECT';
  srcaddr?: string;
  dstaddr?: string;
  srcport?: number;
  dstport?: number;
  interfaceId?: string;
}

export async function handleGetVpcFlowLogs(
  config: NetworkConfig,
  args: GetVpcFlowLogsArgs
): Promise<string> {
  const region = args.region ?? config.region ?? process.env.AWS_DEFAULT_REGION ?? 'us-east-1';
  const ec2Client = createEC2Client(config, region);
  const logsClient = createLogsClient(config, region);

  // Find the CloudWatch log group for this VPC's flow logs
  const flowLogResp = await ec2Client.send(
    new DescribeFlowLogsCommand({ Filter: [{ Name: 'resource-id', Values: [args.vpcId] }] })
  );

  const flowLogs = flowLogResp.FlowLogs ?? [];
  if (flowLogs.length === 0) {
    throw new Error(
      `No flow logs configured for VPC ${args.vpcId}. ` +
      'Enable VPC Flow Logs in AWS Console → VPC → Flow Logs, targeting a CloudWatch log group.'
    );
  }

  const cwFlowLog = flowLogs.find((fl) => fl.LogDestinationType === 'cloud-watch-logs');
  if (!cwFlowLog?.LogGroupName) {
    throw new Error(
      `VPC ${args.vpcId} has flow logs but they are not sent to CloudWatch Logs. ` +
      `Destination type: ${flowLogs[0].LogDestinationType}. ` +
      'Only CloudWatch Logs destination is supported.'
    );
  }

  const logGroupName = cwFlowLog.LogGroupName;
  const timePeriod = args.timePeriod ?? 60;
  const entryLimit = Math.min(args.entryLimit ?? 100, 1000);

  const endTime = args.startTime
    ? new Date(args.startTime)
    : new Date();
  const startTime = new Date(endTime.getTime() - timePeriod * 60 * 1000);

  // Build Logs Insights query
  let filterClause = '';
  const filters: string[] = [];
  if (args.action) filters.push(`action = '${args.action}'`);
  if (args.srcaddr) filters.push(`srcaddr = '${args.srcaddr}'`);
  if (args.dstaddr) filters.push(`dstaddr = '${args.dstaddr}'`);
  if (args.srcport) filters.push(`srcport = ${args.srcport}`);
  if (args.dstport) filters.push(`dstport = ${args.dstport}`);
  if (args.interfaceId) filters.push(`interface_id = '${args.interfaceId}'`);
  if (filters.length > 0) filterClause = ` | filter ${filters.join(' and ')}`;

  const queryString =
    'fields @timestamp, @message' +
    ' | parse @message /(?<version>\\d+) (?<account_id>\\S+) (?<interface_id>\\S+) ' +
    '(?<srcaddr>\\S+) (?<dstaddr>\\S+) (?<srcport>\\d+) (?<dstport>\\d+) ' +
    '(?<protocol>\\d+) (?<packets>\\d+) (?<bytes>\\d+) (?<start>\\d+) (?<end>\\d+) ' +
    '(?<action>\\S+) (?<logstatus>\\S+)/' +
    filterClause +
    ' | sort @timestamp desc';

  const startResp = await logsClient.send(
    new StartQueryCommand({
      logGroupName,
      startTime: Math.floor(startTime.getTime() / 1000),
      endTime: Math.floor(endTime.getTime() / 1000),
      queryString,
      limit: entryLimit,
    })
  );

  const queryId = startResp.queryId;
  if (!queryId) throw new Error('Failed to start CloudWatch Logs Insights query');

  // Poll until complete (max 60s)
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const result = await logsClient.send(new GetQueryResultsCommand({ queryId }));

    if (result.status === 'Complete') {
      const rows = result.results ?? [];
      const lines: string[] = [];
      lines.push(`VPC Flow Logs: ${args.vpcId}`);
      lines.push(`Region: ${region} | Log group: ${logGroupName}`);
      lines.push(`Time range: ${startTime.toISOString()} → ${endTime.toISOString()}`);
      if (filters.length > 0) lines.push(`Filters: ${filters.join(', ')}`);
      lines.push(`Entries returned: ${rows.length}`);
      lines.push('');

      if (rows.length === 0) {
        lines.push('No flow log entries found matching the criteria.');
        lines.push('Note: Flow logs have a 5–15 minute delay from actual traffic.');
      } else {
        rows.forEach((row) => {
          const msg = row.find((f) => f.field === '@message')?.value ?? '';
          const parts = msg.trim().split(' ');
          if (parts.length >= 14) {
            const action = parts[12];
            const icon = action === 'ACCEPT' ? '✅' : action === 'REJECT' ? '❌' : '•';
            lines.push(
              `${icon} ${parts[3]}:${parts[5]} → ${parts[4]}:${parts[6]}  proto:${parts[7]}  bytes:${parts[9]}  [${action}]  eni:${parts[2]}`
            );
          } else {
            lines.push(`• ${msg}`);
          }
        });
      }

      return lines.join('\n');
    }

    if (result.status === 'Failed' || result.status === 'Cancelled' || result.status === 'Timeout') {
      throw new Error(`Flow log query ${result.status}: queryId=${queryId}`);
    }
  }

  throw new Error('VPC flow log query timed out after 60s. Try a shorter time_period or add more filters.');
}
