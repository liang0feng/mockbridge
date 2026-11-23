import React from 'react';
import { Button } from 'antd';
import { ExperimentOutlined } from '@ant-design/icons';
import { PageHeader } from '../components/index.jsx';
import { SkillsTab } from './Studio.jsx';

export default function Skills() {
  return (
    <div className="page">
      <PageHeader
        title="技能库"
        description="内置技能可直接编辑并生成新版本；历史版本随时启用，版本会记录是否内置、是否预置。用技能到「资源生成」里开一个会话即可。"
        actions={
          <Button type="primary" icon={<ExperimentOutlined />} href="/studio">
            去生成资源
          </Button>
        }
      />
      <SkillsTab />
    </div>
  );
}