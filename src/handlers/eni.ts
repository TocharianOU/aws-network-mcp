// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2024 TocharianOU Contributors

import {
  DescribeNetworkInterfacesCommand,
  DescribeSecurityGroupsCommand,
  DescribeRouteTablesCommand,
  DescribeNetworkAclsCommand,
  DescribeRegionsCommand,
  NetworkInterface,
} from '@aws-sdk/client-ec2';
import { NetworkConfig } from '../types.js';
import { createEC2Client } from '../utils/api.js';

// ─────────────────────────────────────────────
// find_ip_address
// ─────────────────────────────────────────────

export interface FindIpAddressArgs {
  ipAddress: string;
  region?: string;
  allRegions?: boolean;
}

async function searchIpInRegion(config: NetworkConfig, ipAddress: string, region: string) {
  const client = createEC2Client(config, region);

  // Try private IP
  let resp = await client.send(
    new DescribeNetworkInterfacesCommand({
      Filters: [{ Name: 'private-ip-address', Values: [ipAddress] }],
    })
  );
  if (resp.NetworkInterfaces && resp.NetworkInterfaces.length > 0) {
    return { eni: resp.NetworkInterfaces[0], region };
  }

  // Try public IP
  resp = await client.send(
    new DescribeNetworkInterfacesCommand({
      Filters: [{ Name: 'association.public-ip', Values: [ipAddress] }],
    })
  );
  if (resp.NetworkInterfaces && resp.NetworkInterfaces.length > 0) {
    return { eni: resp.NetworkInterfaces[0], region };
  }

  return null;
}

export async function handleFindIpAddress(
  config: NetworkConfig,
  args: FindIpAddressArgs
): Promise<string> {
  const defaultRegion = args.region ?? config.region ?? process.env.AWS_DEFAULT_REGION ?? 'us-east-1';

  if (!args.allRegions) {
    const found = await searchIpInRegion(config, args.ipAddress, defaultRegion);
    if (!found) {
      throw new Error(
        `IP address ${args.ipAddress} not found in region ${defaultRegion}. ` +
        'Try allRegions: true to search all regions.'
      );
    }

    return formatEniResult(found.eni, found.region);
  }

  // Search all regions
  const ec2 = createEC2Client(config, defaultRegion);
  const regionsResp = await ec2.send(new DescribeRegionsCommand({}));
  const regions = regionsResp.Regions?.map((r) => r.RegionName!).filter(Boolean) ?? [];

  for (const region of regions) {
    try {
      const found = await searchIpInRegion(config, args.ipAddress, region);
      if (found) return formatEniResult(found.eni, found.region);
    } catch {
      // Skip inaccessible regions
    }
  }

  throw new Error(`IP address ${args.ipAddress} not found in any AWS region.`);
}

function formatEniResult(eni: NetworkInterface, region: string): string {
  const e = eni;

  const lines: string[] = [];
  lines.push(`ENI found for IP address`);
  lines.push(`Region:    ${region}`);
  lines.push(`ENI ID:    ${e.NetworkInterfaceId ?? 'unknown'}`);
  lines.push(`Type:      ${e.InterfaceType ?? 'unknown'}`);
  lines.push(`Status:    ${e.Status ?? 'unknown'}`);
  lines.push(`Private IP: ${e.PrivateIpAddress ?? 'N/A'}`);
  if (e.Association?.PublicIp) lines.push(`Public IP:  ${e.Association.PublicIp}`);
  lines.push(`VPC ID:    ${e.VpcId ?? 'N/A'}`);
  lines.push(`Subnet ID: ${e.SubnetId ?? 'N/A'}`);
  lines.push(`AZ:        ${e.AvailabilityZone ?? 'N/A'}`);
  lines.push('');

  if (e.Groups && e.Groups.length > 0) {
    lines.push(`Security Groups (${e.Groups.length}):`);
    e.Groups.forEach((sg) => lines.push(`  • ${sg.GroupId ?? ''}  ${sg.GroupName ?? ''}`));
    lines.push('');
  }

  if (e.Attachment) {
    lines.push('Attached Resource:');
    if (e.Attachment.InstanceId) lines.push(`  EC2 Instance: ${e.Attachment.InstanceId}`);
    if (e.Attachment.InstanceOwnerId) lines.push(`  Owner:        ${e.Attachment.InstanceOwnerId}`);
    if (e.Attachment.AttachmentId) lines.push(`  Attachment ID: ${e.Attachment.AttachmentId}`);
    lines.push('');
  }

  lines.push('Next step: Use get_eni_details to inspect security group rules and routing.');
  return lines.join('\n');
}

// ─────────────────────────────────────────────
// get_eni_details
// ─────────────────────────────────────────────

export interface GetEniDetailsArgs {
  eniId: string;
  region?: string;
}

export async function handleGetEniDetails(
  config: NetworkConfig,
  args: GetEniDetailsArgs
): Promise<string> {
  const region = args.region ?? config.region ?? process.env.AWS_DEFAULT_REGION ?? 'us-east-1';
  const client = createEC2Client(config, region);

  const eniResp = await client.send(
    new DescribeNetworkInterfacesCommand({ NetworkInterfaceIds: [args.eniId] })
  );
  const eni = eniResp.NetworkInterfaces?.[0];
  if (!eni) throw new Error(`ENI not found: ${args.eniId}`);

  const subnetId = eni.SubnetId!;
  const vpcId = eni.VpcId!;
  const sgIds = (eni.Groups ?? []).map((g) => g.GroupId!).filter(Boolean);

  const [sgResp, rtResp, naclResp] = await Promise.all([
    sgIds.length > 0
      ? client.send(new DescribeSecurityGroupsCommand({ GroupIds: sgIds }))
      : Promise.resolve({ SecurityGroups: [] }),
    client.send(
      new DescribeRouteTablesCommand({
        Filters: [{ Name: 'association.subnet-id', Values: [subnetId] }],
      })
    ),
    client.send(
      new DescribeNetworkAclsCommand({
        Filters: [{ Name: 'association.subnet-id', Values: [subnetId] }],
      })
    ),
  ]);

  // If no explicit RT association, get main route table
  let routeTables = rtResp.RouteTables ?? [];
  if (routeTables.length === 0) {
    const mainRt = await client.send(
      new DescribeRouteTablesCommand({
        Filters: [
          { Name: 'vpc-id', Values: [vpcId] },
          { Name: 'association.main', Values: ['true'] },
        ],
      })
    );
    routeTables = mainRt.RouteTables ?? [];
  }

  const lines: string[] = [];
  lines.push(`ENI Details: ${args.eniId}`);
  lines.push(`Region:      ${region}`);
  lines.push(`Type:        ${eni.InterfaceType}`);
  lines.push(`Status:      ${eni.Status}`);
  lines.push(`Private IP:  ${eni.PrivateIpAddress}`);
  if (eni.Association?.PublicIp) lines.push(`Public IP:   ${eni.Association.PublicIp}`);
  lines.push(`VPC:         ${vpcId}`);
  lines.push(`Subnet:      ${subnetId}`);
  lines.push(`AZ:          ${eni.AvailabilityZone}`);
  lines.push('');

  // Security Groups
  const sgs = sgResp.SecurityGroups ?? [];
  lines.push(`Security Groups (${sgs.length}):`);
  sgs.forEach((sg) => {
    lines.push(`  ▶ ${sg.GroupId}  ${sg.GroupName}  ${sg.Description ?? ''}`);

    lines.push(`    Inbound rules (${sg.IpPermissions?.length ?? 0}):`);
    (sg.IpPermissions ?? []).forEach((rule) => {
      const proto = rule.IpProtocol === '-1' ? 'ALL' : rule.IpProtocol;
      const portStr = rule.FromPort !== undefined
        ? rule.FromPort === rule.ToPort ? `:${rule.FromPort}` : `:${rule.FromPort}-${rule.ToPort}`
        : '';
      const sources = [
        ...(rule.IpRanges ?? []).map((r) => r.CidrIp ?? ''),
        ...(rule.Ipv6Ranges ?? []).map((r) => r.CidrIpv6 ?? ''),
        ...(rule.UserIdGroupPairs ?? []).map((p) => `sg:${p.GroupId}`),
      ].filter(Boolean).join(', ');
      lines.push(`      ALLOW  ${proto}${portStr}  from ${sources || 'any'}`);
    });

    lines.push(`    Outbound rules (${sg.IpPermissionsEgress?.length ?? 0}):`);
    (sg.IpPermissionsEgress ?? []).forEach((rule) => {
      const proto = rule.IpProtocol === '-1' ? 'ALL' : rule.IpProtocol;
      const portStr = rule.FromPort !== undefined
        ? rule.FromPort === rule.ToPort ? `:${rule.FromPort}` : `:${rule.FromPort}-${rule.ToPort}`
        : '';
      const dests = [
        ...(rule.IpRanges ?? []).map((r) => r.CidrIp ?? ''),
        ...(rule.Ipv6Ranges ?? []).map((r) => r.CidrIpv6 ?? ''),
      ].filter(Boolean).join(', ');
      lines.push(`      ALLOW  ${proto}${portStr}  to ${dests || 'any'}`);
    });
    lines.push('');
  });

  // Route Tables
  lines.push(`Route Tables (${routeTables.length}):`);
  routeTables.forEach((rt) => {
    lines.push(`  ▶ ${rt.RouteTableId}`);
    rt.Routes?.forEach((r) => {
      const dst = r.DestinationCidrBlock ?? r.DestinationIpv6CidrBlock ?? r.DestinationPrefixListId ?? '?';
      const via = r.GatewayId ?? r.NatGatewayId ?? r.InstanceId ?? r.TransitGatewayId ?? '?';
      lines.push(`    → ${dst}  via ${via}  [${r.State}]`);
    });
  });
  lines.push('');

  // Network ACLs
  const nacls = naclResp.NetworkAcls ?? [];
  lines.push(`Network ACLs (${nacls.length}):`);
  nacls.forEach((acl) => {
    lines.push(`  ▶ ${acl.NetworkAclId}${acl.IsDefault ? '  (default)' : ''}`);
    const inbound = (acl.Entries ?? []).filter((e) => !e.Egress).sort((a, b) => (a.RuleNumber ?? 0) - (b.RuleNumber ?? 0));
    const outbound = (acl.Entries ?? []).filter((e) => e.Egress).sort((a, b) => (a.RuleNumber ?? 0) - (b.RuleNumber ?? 0));
    lines.push(`    Inbound:`);
    inbound.forEach((e) => {
      const port = e.PortRange ? `:${e.PortRange.From}-${e.PortRange.To}` : '';
      lines.push(`      [${e.RuleNumber}] ${e.RuleAction?.toUpperCase()}  ${e.CidrBlock ?? '*'}${port}`);
    });
    lines.push(`    Outbound:`);
    outbound.forEach((e) => {
      const port = e.PortRange ? `:${e.PortRange.From}-${e.PortRange.To}` : '';
      lines.push(`      [${e.RuleNumber}] ${e.RuleAction?.toUpperCase()}  ${e.CidrBlock ?? '*'}${port}`);
    });
  });

  return lines.join('\n');
}
