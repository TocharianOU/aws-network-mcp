# AWS Network MCP Server

MCP Server for AWS network security investigation: VPC inspection, security group analysis, ENI details, VPC Flow Log queries, and IP address lookup.

## Tools

| Tool | Description |
|------|-------------|
| `list_vpcs` | List all VPCs in a region with CIDR, state, and tags |
| `get_vpc_network_details` | Comprehensive VPC topology: subnets, route tables, IGW, NAT, NACLs, VPC endpoints |
| `get_vpc_flow_logs` | Query VPC Flow Logs via CloudWatch Logs Insights with IP/port/action filters |
| `find_ip_address` | Locate an ENI by private or public IP address |
| `get_eni_details` | Full security group rules, NACLs, and route tables for a network interface |

## Configuration

All settings can be provided via environment variables:

| Variable | Required | Description |
|----------|----------|-------------|
| `AWS_ACCESS_KEY_ID` | Yes | AWS Access Key ID |
| `AWS_SECRET_ACCESS_KEY` | Yes | AWS Secret Access Key |
| `AWS_DEFAULT_REGION` | Yes | Default AWS region (e.g. `us-east-1`) |
| `AWS_SESSION_TOKEN` | No | Session token for temporary credentials |
| `AWS_TIMEOUT` | No | Request timeout in ms (default: `30000`) |
| `MAX_TOKEN_CALL` | No | Token limit per tool call (default: `20000`) |

## Token Limit

Each tool respects the `MAX_TOKEN_CALL` limit. Set `break_token_rule: true` to bypass in critical investigations.

## License

Apache-2.0 — see [LICENSE](LICENSE)
