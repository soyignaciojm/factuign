import { IsString, IsOptional } from 'class-validator';

export class CreateTagDto {
  @IsString()               name: string;
  @IsOptional() @IsString() color?: string;
}

export class SetClientTagsDto {
  @IsString({ each: true }) tag_ids: string[];
}
