// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2024 TocharianOU Contributors

export interface VpcSummary {
  vpcId: string;
  cidrBlock: string;
  state: string;
  isDefault: boolean;
  name?: string;
  tags: Record<string, string>;
}

export interface SubnetInfo {
  subnetId: string;
  cidrBlock: string;
  availabilityZone: string;
  availableIpCount: number;
  mapPublicIpOnLaunch: boolean;
  name?: string;
}

export interface RouteEntry {
  destinationCidr?: string;
  destinationPrefixListId?: string;
  gatewayId?: string;
  natGatewayId?: string;
  instanceId?: string;
  state: string;
}

export interface SecurityGroupRule {
  fromPort?: number;
  toPort?: number;
  protocol: string;
  cidrRanges: string[];
  description?: string;
}

export interface FlowLogEntry {
  version: string;
  accountId: string;
  interfaceId: string;
  srcAddr: string;
  dstAddr: string;
  srcPort: string;
  dstPort: string;
  protocol: string;
  packets: string;
  bytes: string;
  start: string;
  end: string;
  action: string;
  logStatus: string;
}

/** Extract Name tag from AWS Tags array */
export function getNameTag(tags?: Array<{ Key?: string; Value?: string }>): string | undefined {
  return tags?.find((t) => t.Key === 'Name')?.Value;
}

/** Convert AWS Tags array to plain key-value record */
export function tagsToRecord(tags?: Array<{ Key?: string; Value?: string }>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const t of tags ?? []) {
    if (t.Key) result[t.Key] = t.Value ?? '';
  }
  return result;
}
