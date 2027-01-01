import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { MembershipRole } from '../generated/prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import {
  JurisdictionAreaDto,
  LookupDto,
  LookupResultDto,
  SetJurisdictionDto,
} from './dto/jurisdiction.dto';
import { JurisdictionsService } from './jurisdictions.service';

@ApiTags('jurisdictions')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Not authenticated' })
@Controller()
export class JurisdictionsController {
  constructor(private readonly jurisdictions: JurisdictionsService) {}

  @Get('jurisdictions')
  @ApiOperation({
    summary:
      'Boundaries of all municipalities, road agencies and wards (for maps)',
  })
  @ApiOkResponse({ type: [JurisdictionAreaDto] })
  areas(): Promise<JurisdictionAreaDto[]> {
    return this.jurisdictions.areas();
  }

  @Post('jurisdictions/lookup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Who would approve work at these locations (before applying)',
  })
  @ApiOkResponse({ type: LookupResultDto })
  @ApiBadRequestResponse({ description: 'Invalid geometry' })
  lookup(@Body() dto: LookupDto): Promise<LookupResultDto> {
    return this.jurisdictions.lookup(dto);
  }

  @Put('organizations/:id/jurisdiction')
  @Roles(MembershipRole.ADMIN)
  @ApiOperation({ summary: "Set an authority's kind and boundary (admin)" })
  @ApiOkResponse({ type: JurisdictionAreaDto })
  @ApiBadRequestResponse({
    description:
      'Not an authority, invalid boundary, or ward without its municipality',
  })
  @ApiForbiddenResponse({ description: 'Requires ADMIN' })
  setJurisdiction(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetJurisdictionDto,
  ): Promise<JurisdictionAreaDto> {
    return this.jurisdictions.setJurisdiction(id, dto);
  }
}
